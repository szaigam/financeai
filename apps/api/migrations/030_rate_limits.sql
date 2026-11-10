-- Request limits read by src/rate-limit.ts. The general limit starts off: a figure belongs to load testing, not a guess.
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('auth_requests_per_minute','30','Sign-in, sign-up and invitation attempts allowed from one address per minute. 0 turns the limit off'),
  ('api_requests_per_minute','0','Requests allowed per session, or per address without one, per minute. 0 turns the limit off');
