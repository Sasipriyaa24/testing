const crypto = require("crypto");
const KEY = () => {
  const raw = process.env.MFA_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!raw || raw.length < 32) throw new Error("Set MFA_ENCRYPTION_KEY to a random secret of at least 32 characters.");
  return crypto.createHash("sha256").update(raw).digest();
};
function encrypt(value) { const iv=crypto.randomBytes(12); const cipher=crypto.createCipheriv("aes-256-gcm",KEY(),iv); const data=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]); return [iv.toString("hex"),cipher.getAuthTag().toString("hex"),data.toString("hex")].join(":"); }
function decrypt(value) { const [iv,tag,data]=String(value||"").split(":"); const decipher=crypto.createDecipheriv("aes-256-gcm",KEY(),Buffer.from(iv,"hex")); decipher.setAuthTag(Buffer.from(tag,"hex")); return Buffer.concat([decipher.update(Buffer.from(data,"hex")),decipher.final()]).toString("utf8"); }
const B32="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(buffer){let bits=0,value=0,out="";for(const byte of buffer){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=B32[(value>>>(bits-5))&31];bits-=5;}}if(bits>0)out+=B32[(value<<(5-bits))&31];return out;}
function base32Decode(value){let bits=0,buffer=0,out=[];for(const char of String(value).toUpperCase().replace(/=+$/,"")){const n=B32.indexOf(char);if(n<0)throw new Error("Invalid TOTP secret");buffer=(buffer<<5)|n;bits+=5;if(bits>=8){out.push((buffer>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
function generateSecret(bytes=20) { return base32Encode(crypto.randomBytes(bytes)); }
function codeAt(secret, counter) { const key=base32Decode(secret); const msg=Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter)); const h=crypto.createHmac("sha1",key).update(msg).digest(); const off=h[h.length-1]&15; return String((h.readUInt32BE(off)&0x7fffffff)%1000000).padStart(6,"0"); }
function verifyTotp(secret, code) { if(!/^\d{6}$/.test(String(code||""))) return false; const counter=Math.floor(Date.now()/30000); for(let w=-1;w<=1;w++){const a=Buffer.from(codeAt(secret,counter+w));const b=Buffer.from(String(code));if(a.length===b.length&&crypto.timingSafeEqual(a,b)) return true;} return false; }
function hash(value){return crypto.createHash("sha256").update(value).digest("hex");}
module.exports={encrypt,decrypt,generateSecret,verifyTotp,hash};
