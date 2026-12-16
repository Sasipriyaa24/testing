const mongoose = require("mongoose");
const Complaint = require("../models/CustomerComplaint");
const Trip = require("../models/Trip");
const User = require("../models/User");
const Notification = require("../models/Notification");
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const isManager = (u) => ["FLEET_MANAGER", "SUPER_ADMIN"].includes(u.role);
const publicSelect = "fullName email phone role";
const makeNumber = (type) => `${type === "SERVICE_REQUEST" ? "SR" : "CMP"}-${Date.now().toString().slice(-8)}-${Math.floor(Math.random()*90+10)}`;
async function notify(userIds, title, message, link, priority = "NORMAL") {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  if (!ids.length) return;
  await Notification.insertMany(ids.map(recipient => ({ recipient, type: "COMPLAINT_UPDATE", category: "COMPLAINT", title, message, link, priority, data: {} })), { ordered: false }).catch(() => {});
}
function actorEntry(req, action, fromStatus = "", toStatus = "", note = "") {
  return { action, fromStatus, toStatus, note, actor: req.user._id, actorName: req.user.fullName || req.user.email || "FleetFlow user" };
}
function attachmentInput(items) {
  if (items == null) return [];
  if (!Array.isArray(items) || items.length > 5) throw new Error("You can upload a maximum of 5 attachments.");
  const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
  return items.map((f) => {
    if (!f || !allowed.includes(f.mimeType) || typeof f.data !== "string" || !f.data) throw new Error("Attachments must be JPG, PNG, WEBP or PDF files.");
    const raw = f.data.replace(/^data:[^;]+;base64,/, "");
    const size = Buffer.from(raw, "base64").length;
    if (size > 1500 * 1024) throw new Error("Each attachment must be 1.5 MB or smaller so the request stays within the server upload limit.");
    return { name: String(f.name || "attachment").slice(0, 180), mimeType: f.mimeType, data: raw, size };
  });
}
function safeDoc(doc, customerView = false) {
  const o = doc.toObject ? doc.toObject() : doc;
  if (customerView) {
    o.messages = (o.messages || []).filter(m => m.visibility === "CUSTOMER");
    o.activityHistory = (o.activityHistory || []).map(h => ({ action: h.action, fromStatus: h.fromStatus, toStatus: h.toStatus, note: "", actorName: h.actorName, createdAt: h.createdAt }));
  }
  o.attachments = (o.attachments || []).map(a => ({ _id: a._id, name: a.name, mimeType: a.mimeType, size: a.size }));
  return o;
}
async function create(req, res) {
  try {
    const { requestType, category, subject, description, relatedTrip, priority, attachments } = req.body;
    if (!["COMPLAINT", "SERVICE_REQUEST"].includes(requestType)) return fail(res, 400, "Select Complaint or Service Request.");
    if (!category || !subject?.trim() || !description?.trim()) return fail(res, 400, "Category, subject and description are required.");
    let trip = null;
    if (relatedTrip) {
      if (!mongoose.isValidObjectId(relatedTrip)) return fail(res, 400, "Invalid related trip.");
      trip = await Trip.findOne({ _id: relatedTrip, customer: req.user._id }).select("_id");
      if (!trip) return fail(res, 404, "Related trip was not found for this customer.");
    }
    const files = attachmentInput(attachments);
    const managers = await User.find({ role: "FLEET_MANAGER", isActive: true, accountStatus: "ACTIVE" }).select("_id").lean();
    const complaint = await Complaint.create({ complaintNumber: makeNumber(requestType), requestType, customer: req.user._id, relatedTrip: trip?._id || null, category: String(category).slice(0,80), subject: String(subject).trim(), description: String(description).trim(), priority: ["LOW","MEDIUM","HIGH","URGENT"].includes(priority) ? priority : "MEDIUM", assignedTo: managers[0]?._id || null, attachments: files, activityHistory: [{ action: "SUBMITTED", toStatus: "SUBMITTED", note: "Request submitted by customer.", actor: req.user._id, actorName: req.user.fullName }] });
    await notify(managers.map(m=>m._id), `New ${requestType === "COMPLAINT" ? "complaint" : "service request"}`, `${complaint.complaintNumber}: ${complaint.subject}`, "/fleet-manager/complaints", complaint.priority === "URGENT" ? "URGENT" : "HIGH");
    return res.status(201).json({ success: true, message: "Your request has been submitted.", complaint: safeDoc(complaint, true) });
  } catch (e) { return fail(res, 400, e.message || "Unable to submit request."); }
}
async function myList(req,res) {
  try { const docs = await Complaint.find({ customer:req.user._id }).populate("relatedTrip", "tripId pickupLocation destination scheduledStart tripStatus").sort({ createdAt:-1 }).limit(200).lean(); return res.json({success:true, complaints:docs.map(d=>safeDoc(d,true))}); }
  catch(e){return fail(res,500,"Unable to load your complaints.");}
}
async function managerList(req,res) {
  try {
    const filter={};
    if(req.query.status && req.query.status!=="ALL") filter.status=String(req.query.status).toUpperCase();
    if(req.query.type && req.query.type!=="ALL") filter.requestType=String(req.query.type).toUpperCase();
    if(req.query.priority && req.query.priority!=="ALL") filter.priority=String(req.query.priority).toUpperCase();
    if(req.query.search) { const s=String(req.query.search).slice(0,100); const escaped=s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"); filter.$or=[{complaintNumber:new RegExp(escaped,"i")},{subject:new RegExp(escaped,"i")}]; }
    const docs=await Complaint.find(filter).populate("customer",publicSelect).populate("relatedTrip","tripId pickupLocation destination scheduledStart tripStatus vehicle driver").populate("assignedTo",publicSelect).sort({priority:-1,createdAt:-1}).limit(300).lean();
    const counts=await Complaint.aggregate([{ $group:{_id:"$status",count:{$sum:1}} }]);
    return res.json({success:true,complaints:docs.map(d=>safeDoc(d,false)),counts:counts.reduce((a,x)=>(a[x._id]=x.count,a),{})});
  } catch(e){return fail(res,500,"Unable to load complaints.");}
}
async function getOne(req,res) {
  try {
    if(!mongoose.isValidObjectId(req.params.id)) return fail(res,400,"Invalid complaint ID.");
    const doc=await Complaint.findById(req.params.id).populate("customer",publicSelect).populate("relatedTrip","tripId pickupLocation destination scheduledStart tripStatus vehicle driver").populate("assignedTo",publicSelect).populate("messages.author","fullName role");
    if(!doc) return fail(res,404,"Complaint not found.");
    if(!isManager(req.user) && String(doc.customer?._id || doc.customer)!==String(req.user._id)) return fail(res,403,"You cannot access this complaint.");
    return res.json({success:true,complaint:safeDoc(doc,!isManager(req.user))});
  } catch(e){return fail(res,500,"Unable to load complaint details.");}
}
async function updateStatus(req,res) {
  try {
    const {status,note=""}=req.body; const allowed=["UNDER_REVIEW","IN_PROGRESS","WAITING_FOR_CUSTOMER","REJECTED","REOPENED"];
    if(!allowed.includes(status)) return fail(res,400,"Invalid status update.");
    const doc=await Complaint.findById(req.params.id); if(!doc)return fail(res,404,"Complaint not found.");
    if(["CLOSED","RESOLVED"].includes(doc.status) && status!=="REOPENED") return fail(res,409,"Reopen the request before changing its status.");
    const old=doc.status; doc.status=status; doc.activityHistory.push(actorEntry(req,"STATUS_UPDATED",old,status,String(note).slice(0,2000))); await doc.save();
    await notify([doc.customer],"Complaint status updated",`${doc.complaintNumber} is now ${status.replaceAll("_"," ")}.`,"/customer/complaints");
    return res.json({success:true,complaint:safeDoc(doc,false)});
  }catch(e){return fail(res,500,"Unable to update complaint status.");}
}
async function assign(req,res) {
  try { const {assignedTo,department="FLEET_MANAGER"}=req.body; if(assignedTo && !mongoose.isValidObjectId(assignedTo))return fail(res,400,"Invalid assignee.");
    let user=null; if(assignedTo){user=await User.findOne({_id:assignedTo,role:{$in:["FLEET_MANAGER","TRIP_MANAGER","DISPATCHER","MAINTENANCE_MANAGER","FINANCE_MANAGER"]},isActive:true}).select("_id fullName");if(!user)return fail(res,404,"Active employee not found.");}
    const doc=await Complaint.findById(req.params.id);if(!doc)return fail(res,404,"Complaint not found.");doc.assignedTo=user?._id||null;doc.assignedDepartment=String(department).slice(0,60);doc.activityHistory.push(actorEntry(req,"ASSIGNED","",doc.status,`Assigned to ${user?.fullName||"unassigned"} (${doc.assignedDepartment}).`));await doc.save();
    await notify([doc.customer,user?._id],"Complaint assignment updated",`${doc.complaintNumber} has been assigned for review.`,"/customer/complaints");return res.json({success:true,complaint:safeDoc(doc,false)});
  }catch(e){return fail(res,500,"Unable to assign complaint.");}
}
async function addMessage(req,res) {
  try { const {message,visibility="CUSTOMER"}=req.body;if(!message?.trim())return fail(res,400,"Enter a message.");const doc=await Complaint.findById(req.params.id);if(!doc)return fail(res,404,"Complaint not found.");
    const manager=isManager(req.user); if(!manager && String(doc.customer)!==String(req.user._id))return fail(res,403,"You cannot access this complaint.");
    if(!manager && visibility!=="CUSTOMER")return fail(res,403,"Customers cannot add internal notes.");
    const vis=manager && visibility==="INTERNAL"?"INTERNAL":"CUSTOMER";
    doc.messages.push({author:req.user._id,authorName:req.user.fullName,authorRole:req.user.role,message:String(message).trim(),visibility:vis});doc.activityHistory.push(actorEntry(req,vis==="INTERNAL"?"INTERNAL_NOTE":"MESSAGE_ADDED","",doc.status,vis==="INTERNAL"?"Internal note added.":"A customer-visible message was added."));await doc.save();
    if(vis==="CUSTOMER") await notify(manager?[doc.customer]:[doc.assignedTo],manager?"Fleet Manager replied":"Customer replied",`${doc.complaintNumber}: ${String(message).trim().slice(0,160)}`,manager?"/customer/complaints":"/fleet-manager/complaints");
    return res.status(201).json({success:true,complaint:safeDoc(doc,!manager)});
  }catch(e){return fail(res,500,"Unable to add message.");}
}
async function resolve(req,res) {
  try { const {investigationSummary,correctiveAction,resolution}=req.body;if(!investigationSummary?.trim()||!correctiveAction?.trim()||!resolution?.trim())return fail(res,400,"Investigation summary, corrective action and resolution are required.");const doc=await Complaint.findById(req.params.id);if(!doc)return fail(res,404,"Complaint not found.");if(doc.status==="CLOSED")return fail(res,409,"Closed requests cannot be resolved again.");const old=doc.status;doc.investigationSummary=String(investigationSummary).trim();doc.correctiveAction=String(correctiveAction).trim();doc.resolution=String(resolution).trim();doc.status="RESOLVED";doc.resolvedAt=new Date();doc.reopenUntil=new Date(Date.now()+7*86400000);doc.activityHistory.push(actorEntry(req,"RESOLVED",old,"RESOLVED",doc.resolution));doc.messages.push({author:req.user._id,authorName:req.user.fullName,authorRole:req.user.role,message:`Resolution: ${doc.resolution}`,visibility:"CUSTOMER"});await doc.save();await notify([doc.customer],"Your request has been resolved",`${doc.complaintNumber}: ${doc.resolution.slice(0,180)}`,"/customer/complaints");return res.json({success:true,complaint:safeDoc(doc,false)});}
  catch(e){return fail(res,500,"Unable to resolve complaint.");}
}
async function reopen(req,res) {
  try {const doc=await Complaint.findById(req.params.id);if(!doc)return fail(res,404,"Complaint not found.");if(String(doc.customer)!==String(req.user._id))return fail(res,403,"You cannot reopen this complaint.");if(doc.status!=="RESOLVED"||!doc.reopenUntil||doc.reopenUntil<new Date())return fail(res,409,"This complaint is no longer eligible for reopening.");const old=doc.status;doc.status="REOPENED";doc.resolvedAt=null;doc.activityHistory.push(actorEntry(req,"REOPENED",old,"REOPENED","Customer requested further assistance."));doc.messages.push({author:req.user._id,authorName:req.user.fullName,authorRole:req.user.role,message:String(req.body.reason||"I still need assistance with this issue.").slice(0,3000),visibility:"CUSTOMER"});await doc.save();const managers=await User.find({role:"FLEET_MANAGER",isActive:true}).select("_id").lean();await notify(managers.map(x=>x._id),"Complaint reopened",`${doc.complaintNumber} was reopened by the customer.`,"/fleet-manager/complaints","HIGH");return res.json({success:true,complaint:safeDoc(doc,true)});}catch(e){return fail(res,500,"Unable to reopen complaint.");}
}
async function close(req,res){try{const doc=await Complaint.findById(req.params.id);if(!doc)return fail(res,404,"Complaint not found.");if(doc.status!=="RESOLVED")return fail(res,409,"Only resolved requests can be closed.");const old=doc.status;doc.status="CLOSED";doc.closedAt=new Date();doc.activityHistory.push(actorEntry(req,"CLOSED",old,"CLOSED","Complaint closed by Fleet Manager."));await doc.save();await notify([doc.customer],"Complaint closed",`${doc.complaintNumber} has been closed.`,"/customer/complaints");return res.json({success:true,complaint:safeDoc(doc,false)});}catch(e){return fail(res,500,"Unable to close complaint.");}}
async function getAttachment(req,res){
  try { const doc=await Complaint.findById(req.params.id).select("customer attachments"); if(!doc)return fail(res,404,"Complaint not found."); if(!isManager(req.user)&&String(doc.customer)!==String(req.user._id))return fail(res,403,"You cannot access this attachment."); const file=doc.attachments.id(req.params.attachmentId); if(!file)return fail(res,404,"Attachment not found."); return res.json({success:true,attachment:{name:file.name,mimeType:file.mimeType,data:file.data}}); } catch(e){return fail(res,500,"Unable to load attachment.");}
}
async function analytics(req,res){try{const [total,byStatus,byType,urgent,pending]=await Promise.all([Complaint.countDocuments(),Complaint.aggregate([{$group:{_id:"$status",count:{$sum:1}}}]),Complaint.aggregate([{$group:{_id:"$requestType",count:{$sum:1}}}]),Complaint.countDocuments({priority:"URGENT",status:{$nin:["CLOSED","RESOLVED"]}}),Complaint.countDocuments({status:{$in:["SUBMITTED","UNDER_REVIEW","IN_PROGRESS","REOPENED"]}})]);return res.json({success:true,total,urgent,pending,byStatus:byStatus.reduce((a,x)=>(a[x._id]=x.count,a),{}),byType:byType.reduce((a,x)=>(a[x._id]=x.count,a),{})});}catch(e){return fail(res,500,"Unable to load complaint analytics.");}}
module.exports={create,myList,managerList,getOne,updateStatus,assign,addMessage,resolve,reopen,close,analytics,getAttachment};
