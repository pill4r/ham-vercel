// Windows 下未开启开发者模式/管理员权限时,fs.symlink 会报 EPERM。
// vercel CLI 的匿名临时部署(--temporary)在本地构建时会用符号链接给
// serverless functions 去重;此补丁在失败时降级为递归复制目录。
// 仅通过 NODE_OPTIONS=--require 预加载,用于本机 `npm run deploy:temp`。
const fs = require("fs");
const path = require("path");

function fallbackCopy(target, linkPath) {
  const absTarget = path.isAbsolute(target)
    ? target
    : path.resolve(path.dirname(linkPath), target);
  fs.cpSync(absTarget, linkPath, { recursive: true, dereference: true });
}

const origSync = fs.symlinkSync;
fs.symlinkSync = function patchedSymlinkSync(target, linkPath, type) {
  try {
    return origSync.call(fs, target, linkPath, type);
  } catch (err) {
    if (err.code !== "EPERM") throw err;
    fallbackCopy(target, linkPath);
  }
};

const origAsync = fs.promises.symlink;
fs.promises.symlink = async function patchedSymlink(target, linkPath, type) {
  try {
    return await origAsync.call(fs.promises, target, linkPath, type);
  } catch (err) {
    if (err.code !== "EPERM") throw err;
    fallbackCopy(target, linkPath);
  }
};

const origCb = fs.symlink;
fs.symlink = function patchedSymlinkCb(target, linkPath, ...rest) {
  const callback = rest.pop();
  origCb.call(fs, target, linkPath, ...rest, (err, ...args) => {
    if (err && err.code === "EPERM") {
      try {
        fallbackCopy(target, linkPath);
        return callback(null);
      } catch (copyErr) {
        return callback(copyErr);
      }
    }
    callback(err, ...args);
  });
};

module.exports = {};
