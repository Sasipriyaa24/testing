const SENSITIVE=/(password|token|secret|otp|authorization|cookie|recovery)/i;
function clean(value){if(Array.isArray(value))return value.map(clean);if(value&&typeof value==="object"){const out={};for(const [k,v] of Object.entries(value))out[k]=SENSITIVE.test(k)?"[REDACTED]":clean(v);return out;}if(typeof value==="string")return value.replace(/[\r\n\t]/g," ").slice(0,2000);return value;}
function log(level,event,fields={}){const entry={timestamp:new Date().toISOString(),level,event,...clean(fields)};const line=JSON.stringify(entry);(level==="error"?console.error:level==="warn"?console.warn:console.log)(line);}
module.exports={info:(e,f)=>log("info",e,f),warn:(e,f)=>log("warn",e,f),error:(e,f)=>log("error",e,f)};
