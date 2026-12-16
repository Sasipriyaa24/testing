const { evaluatePredictiveMaintenance } = require("../services/predictiveMaintenanceService");
const logger = require("../utils/logger");
const { sendOperationalAlert } = require("../services/alertService");
const DAY_MS = 24 * 60 * 60 * 1000;

function startPredictiveMaintenanceJob({ io } = {}) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await evaluatePredictiveMaintenance({ io, notify: true });
      logger.info("background_job_succeeded", { job: "predictiveMaintenance", evaluatedVehicles: result.evaluatedVehicles, findings: result.findings });
    } catch (error) {
      logger.error("background_job_failed", { job: "predictiveMaintenance", message: error.message });
      await sendOperationalAlert({ job: "predictiveMaintenance", subject: "Predictive maintenance job failed", message: error.message }).catch(() => {});
    } finally {
      running = false;
    }
  };
  const initial = setTimeout(run, 30 * 1000);
  const interval = setInterval(run, DAY_MS);
  if (typeof initial.unref === "function") initial.unref();
  if (typeof interval.unref === "function") interval.unref();
  return () => { clearTimeout(initial); clearInterval(interval); };
}

module.exports = { startPredictiveMaintenanceJob };
