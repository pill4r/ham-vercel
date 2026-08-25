import type { NextConfig } from "next";
import withPWA from "@ducanh2912/next-pwa";

const isDev = process.env.NODE_ENV === "development";
const isTurbopack = !!process.env.TURBOPACK;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
    ];
  },
};

const pwa = withPWA({
	dest: "public",
	disable: isDev,
	register: true,
	// 立即激活新版本：否则旧 SW 要等用户关掉所有标签页才更新，
	// 硬刷新也无效，容易让人看到旧版以为"没部署上去"
	skipWaiting: true,
	sw: "sw.js",
	// 注意：next-pwa v10 的 runtimeCaching 必须放在 workboxOptions 内，
	// 放在顶层会被静默忽略（上游仓库的历史问题）。
	// @ts-expect-error 运行时支持 workboxOptions，但其类型定义 PWAConfig 缺少该字段
	workboxOptions: {
		// buildId 每次构建随机生成，会出现在 _buildManifest/_ssgManifest 的 URL 里，
		// 导致源码不变时 sw.js 字节也变 → 浏览器误报“有新版本”。
		// 排除这两个仅用于路由预取提示的小文件，让 sw.js 在无代码变更时保持稳定。
		exclude: [/\/_buildManifest\.js$/, /\/_ssgManifest\.js$/],
		runtimeCaching: [
			{
				// API 请求（认证/复习进度）不走任何缓存，避免读到过期进度
				urlPattern: /^\/api\/.*$/,
				handler: "NetworkOnly",
			},
			{
				// Questions JSON: prefer network for freshness, fallback to cache when offline
				urlPattern: /\/questions\/.*\.json$/,
				handler: "NetworkFirst",
				options: {
					cacheName: "questions-json",
					expiration: {
						maxEntries: 10,
						maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
					},
				},
			},
			{
				// Question images: prefer cache but revalidate in background to get new images after updates
				urlPattern: /\/questions\/images\/.*\.(?:png|jpg|jpeg|gif|webp|svg)$/,
				handler: "StaleWhileRevalidate",
				options: {
					cacheName: "question-images",
					expiration: {
						maxEntries: 300,
						maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
					},
				},
			},
		],
	},
});

const config: NextConfig = isTurbopack ? nextConfig : pwa(nextConfig);

export default config;


