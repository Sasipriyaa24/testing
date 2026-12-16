const COOKIE_NAME = "fleet_token";
const REFRESH_COOKIE_NAME = "fleet_refresh";
const refreshCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/auth", maxAge: 7 * 24 * 60 * 60 * 1000 };
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: 24 * 60 * 60 * 1000,
};
module.exports = { COOKIE_NAME, cookieOptions, REFRESH_COOKIE_NAME, refreshCookieOptions };
