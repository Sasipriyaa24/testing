const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  vendorId: { type: String, unique: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  category: { type: String, enum: ["REPAIR_SHOP", "SPARE_PARTS", "TYRE_DEALER", "SERVICE_PROVIDER", "OTHER"], required: true },
  contactPerson: { type: String, trim: true, default: "" },
  phone: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, default: "" },
  address: { type: String, trim: true, default: "" },
  taxId: { type: String, trim: true, default: "" },
  services: [{ type: String, trim: true }],
  status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE", index: true },
  notes: { type: String, trim: true, default: "" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });
schema.pre("validate", async function() {
  if (!this.vendorId && this.isNew) {
    const Vendor = mongoose.model("Vendor");
    const count = await Vendor.countDocuments();
    this.vendorId = `VEN-${String(count + 1).padStart(4, "0")}`;
  }
});
module.exports = mongoose.model("Vendor", schema);
