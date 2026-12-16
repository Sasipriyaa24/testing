const jwt = require("jsonwebtoken");
const generateToken = (userId, accessVersion = 0, sessionId = null) => jwt.sign({ userId: String(userId), accessVersion, ...(sessionId ? { sid: String(sessionId) } : {}) }, process.env.JWT_SECRET, { expiresIn: "15m", algorithm: "HS256" });
module.exports = generateToken;
