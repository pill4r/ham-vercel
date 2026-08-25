CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS review_cards (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank TEXT NOT NULL CHECK (bank IN ('A','B','C')),
  question_key TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','learning','review','relearning')),
  ease_factor REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reps INT NOT NULL DEFAULT 0,
  lapses INT NOT NULL DEFAULT 0,
  last_grade SMALLINT,
  last_answered_correct BOOLEAN,
  last_reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, bank, question_key)
);

CREATE INDEX IF NOT EXISTS idx_review_cards_user_due ON review_cards(user_id, bank, due_at);

-- FSRS 调度字段（stability/difficulty 为 0 表示未初始化）与学习步位置
ALTER TABLE review_cards ADD COLUMN IF NOT EXISTS stability REAL NOT NULL DEFAULT 0;
ALTER TABLE review_cards ADD COLUMN IF NOT EXISTS difficulty REAL NOT NULL DEFAULT 0;
ALTER TABLE review_cards ADD COLUMN IF NOT EXISTS learning_step INT NOT NULL DEFAULT 0;

-- 用户选择的调度算法：老用户保持 SM-2（迁移时补 'sm2'），新注册默认 FSRS（推荐，与新版 Anki 一致）
ALTER TABLE users ADD COLUMN IF NOT EXISTS srs_algorithm TEXT;
UPDATE users SET srs_algorithm = 'sm2' WHERE srs_algorithm IS NULL;
ALTER TABLE users ALTER COLUMN srs_algorithm SET DEFAULT 'fsrs';
ALTER TABLE users ALTER COLUMN srs_algorithm SET NOT NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_srs_algorithm_check;
ALTER TABLE users ADD CONSTRAINT users_srs_algorithm_check CHECK (srs_algorithm IN ('sm2','fsrs'));

-- 逐次评分日志（统计用：每日复习量、正确率、评分分布、连续打卡）
CREATE TABLE IF NOT EXISTS review_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank TEXT NOT NULL CHECK (bank IN ('A','B','C')),
  question_key TEXT NOT NULL,
  graded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 1 AND 4),
  correct BOOLEAN NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_logs_user_time ON review_logs(user_id, graded_at);
