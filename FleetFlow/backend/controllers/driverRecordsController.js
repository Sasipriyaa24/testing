const mongoose=require("mongoose");const fs=require("fs");const path=require("path");const crypto=require("crypto");const Vehicle=require("../models/Vehicle");
const DriverProfile=require("../models/DriverProfile");const FuelExpense=require("../models/FuelExpense");
const MaintenanceRecord=require("../models/MaintenanceRecord");
const MaintenanceWorkOrder=require("../models/MaintenanceWorkOrder");
const Expense=require("../models/Expense");
const TripExpense=require("../models/TripExpense");
const DriverExpense=require("../models/DriverExpense");
const Trip=require("../models/Trip");
const fail=(res,s,m)=>res.status(s).json({success:false,message:m});
async function ownedVehicleIds(userId){
    const profile=await DriverProfile.findOne({user:userId}).select("assignedVehicle driverType").lean();const filter=profile?.driverType==="OWNER_DRIVER"?{ownerId:userId}:{$or:[{ownerId:userId},{assignedDriver:userId},...(profile?.assignedVehicle?[{_id:profile.assignedVehicle}]:[])]};const ids=await Vehicle.find(filter).select("_id").lean();return ids.map(x=>x._id);}
async function records(req,res){try{const ids=await ownedVehicleIds(req.user._id);
const [vehicles,fuel,maintenance,workOrders,expenses,tripExpenses,driverExpenses]=await Promise.all([Vehicle.find({_id:{$in:ids}}).select("registrationNumber vehicleNumber vehicleType status capacity currentOdometer").lean(),FuelExpense.find({vehicle:{$in:ids}}).populate("vehicle","registrationNumber vehicleNumber").
    populate("trip","tripId").sort({fuelDate:-1}).limit(500).lean(),MaintenanceRecord.find({vehicle:{$in:ids}}).populate("vehicle","registrationNumber vehicleNumber").sort({completionDate:-1,createdAt:-1}).limit(500).lean(),MaintenanceWorkOrder.find({vehicle:{$in:ids}}).sort({createdAt:-1}).limit(500).lean(),Expense.find({vehicle:{$in:ids}}).populate("trip","tripId").populate("driver","fullName").sort({expenseDate:-1}).limit(500).lean(),TripExpense.find({vehicle:{$in:ids}}).populate("trip","tripId").populate("driver","fullName").sort({expenseDate:-1}).limit(500).lean(),DriverExpense.find({driver:req.user._id,vehicle:{$in:ids}}).populate("trip","tripId").sort({expenseDate:-1}).limit(500).lean()]);const assignedTrips=await Trip.find({driver:req.user._id}).select("tripId pickupLocation destination scheduledStart tripStatus vehicle").populate("vehicle","registrationNumber vehicleNumber").sort({scheduledStart:-1}).limit(200).lean();const expenseRows=[...expenses.map(x=>({...x,proof:x.proof?.storagePath&&String(x.driver?._id||x.driver)===String(req.user._id)?{originalName:x.proof.originalName,mimeType:x.proof.mimeType,size:x.proof.size,uploadedAt:x.proof.uploadedAt}:null,source:"EXPENSE",date:x.expenseDate,expenseType:x.category})),...tripExpenses.map(x=>({...x,source:"TRIP_EXPENSE",date:x.expenseDate,expenseType:x.category})),...driverExpenses.map(x=>({...x,source:"DRIVER_EXPENSE",date:x.expenseDate,expenseType:x.category}))].sort((a,b)=>new Date(b.date)-new Date(a.date));return res.json({success:true,vehicles,trips:assignedTrips,fuel,maintenance,workOrders,expenses:expenseRows,totals:{fuelCost:fuel.reduce((s,x)=>s+Number(x.totalAmount||0),0),fuelQuantity:fuel.reduce((s,x)=>s+Number(x.litres||0),0),maintenanceCost:maintenance.reduce((s,x)=>s+Number(x.totalCost||0),0),vehicleExpenses:expenseRows.reduce((s,x)=>s+Number(x.amount||0),0)}});}catch(e){console.error(e);return fail(res,500,"Unable to load your vehicle history.");}}
async function submitExpense(req,res){try{
    const {trip,vehicle,category,amount,expenseDate,description,receiptNumber,notes,proof}=req.body||{};
    const allowedCategories=["FUEL","TOLL","PARKING","OTHER","DRIVER_ALLOWANCE","FOOD","LOADING","UNLOADING","WEIGHBRIDGE","PERMIT"];
    const normalizedCategory=String(category||"").toUpperCase();
    if(!allowedCategories.includes(normalizedCategory))return fail(res,400,"Choose a valid trip expense category.");
    if(!Number.isFinite(Number(amount))||Number(amount)<=0)return fail(res,400,"Amount must be greater than zero.");
    const ids=await ownedVehicleIds(req.user._id);
    if(vehicle&&!ids.some(x=>String(x)===String(vehicle)))return fail(res,403,"You are not authorized to submit an expense for this vehicle.");
    let t=null;
    if(trip){if(!mongoose.Types.ObjectId.isValid(trip))return fail(res,400,"Invalid trip.");t=await Trip.findOne({_id:trip,driver:req.user._id}).select("_id vehicle").lean();if(!t)return fail(res,403,"Trip is not assigned to you.");}
    const v=t?.vehicle||vehicle||ids[0]||null;
    if(!v)return fail(res,400,"A vehicle is required for the expense.");
    if(!proof?.data)return fail(res,400,"Upload a receipt photo or PDF document as proof for this expense.");
    let proofRecord={storagePath:"",originalName:"",mimeType:"",size:0,uploadedAt:null};
    if(proof?.data){
      const match=String(proof.data).match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
      if(!match)return fail(res,400,"Proof must be a JPG, PNG, WEBP image or PDF document.");
      const buffer=Buffer.from(match[2],"base64");
      if(!buffer.length||buffer.length>5*1024*1024)return fail(res,400,"Proof file must be smaller than 5 MB.");
      const mime=match[1];const ext={"image/jpeg":".jpg","image/png":".png","image/webp":".webp","application/pdf":".pdf"}[mime];
      const folder=path.join(__dirname,"..","uploads","expense-proofs");fs.mkdirSync(folder,{recursive:true});
      const fileName=`${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;const absolute=path.join(folder,fileName);
      fs.writeFileSync(absolute,buffer,{flag:"wx"});
      proofRecord={storagePath:fileName,originalName:String(proof.name||`expense-proof${ext}`).replace(/[\\/\0]/g,"_").slice(0,180),mimeType:mime,size:buffer.length,uploadedAt:new Date()};
    }
    const number=`DRV-${Date.now()}-${Math.floor(Math.random()*1000)}`;
    const doc=await Expense.create({expenseNumber:number,category:normalizedCategory,description:String(description||"").trim()||normalizedCategory,amount:Number(amount),expenseDate:new Date(expenseDate||Date.now()),vehicle:v,driver:req.user._id,trip:t?._id||null,receiptNumber:receiptNumber||"",notes:notes||"",proof:proofRecord,createdBy:req.user._id,status:"PENDING"});
    const io=req.app.get("io");if(io)io.emit("expenseSubmitted",{expenseId:doc._id,driver:req.user._id});
    return res.status(201).json({success:true,message:"Expense and proof submitted for Finance review.",expense:doc});
  }catch(e){console.error(e);return fail(res,400,e.message||"Unable to submit expense.");}}
async function downloadExpenseProof(req,res){try{
  if(!mongoose.Types.ObjectId.isValid(req.params.id))return fail(res,400,"Invalid expense ID.");
  const doc=await Expense.findById(req.params.id).select("driver proof createdBy").lean();if(!doc||!doc.proof?.storagePath)return fail(res,404,"Proof file not found.");
  if(String(doc.driver)!==String(req.user._id))return fail(res,403,"You are not authorized to view this proof.");
  const absolute=path.join(__dirname,"..","uploads","expense-proofs",path.basename(doc.proof.storagePath));if(!fs.existsSync(absolute))return fail(res,404,"Proof file is no longer available.");
  res.setHeader("Content-Type",doc.proof.mimeType||"application/octet-stream");res.setHeader("Content-Disposition",`attachment; filename="${String(doc.proof.originalName||"expense-proof").replace(/[\"\r\n]/g,"_")}"`);return res.sendFile(absolute);
}catch(e){console.error(e);return fail(res,500,"Unable to download proof file.");}}
async function downloadExpenseProofForFinance(req,res){try{
  if(!mongoose.Types.ObjectId.isValid(req.params.id))return fail(res,400,"Invalid expense ID.");
  const doc=await Expense.findById(req.params.id).select("proof").lean();if(!doc||!doc.proof?.storagePath)return fail(res,404,"Proof file not found.");
  const absolute=path.join(__dirname,"..","uploads","expense-proofs",path.basename(doc.proof.storagePath));if(!fs.existsSync(absolute))return fail(res,404,"Proof file is no longer available.");
  res.setHeader("Content-Type",doc.proof.mimeType||"application/octet-stream");res.setHeader("Content-Disposition",`attachment; filename="${String(doc.proof.originalName||"expense-proof").replace(/[\"\r\n]/g,"_")}"`);return res.sendFile(absolute);
}catch(e){console.error(e);return fail(res,500,"Unable to download proof file.");}}
module.exports={records,submitExpense,downloadExpenseProof,downloadExpenseProofForFinance};
