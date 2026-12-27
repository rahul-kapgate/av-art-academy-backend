import logger from "../../../config/logger.js";
import { studentLiveService } from "./student-live.service.js";

// Lazy expiry on every student request is the authoritative fallback. The
// periodic worker also completes abandoned attempts while the server is awake.
export function startLiveAttemptExpiryWorker() {
  let running=false;
  let stopped=false;
  const tick=async()=>{
    if(running||stopped)return;
    running=true;
    try {
      // Bound the work per tick even if the server was asleep for a while.
      for(let batch=0;batch<4&&!stopped;batch++) {
        const count=await studentLiveService.expireDue(25);
        if(count<25)break;
      }
    } catch(error) {
      logger.error({code:error.cause?.code??error.code??"LIVE_EXPIRY_ERROR"},"Live test expiry job failed; will retry");
    } finally { running=false; }
  };
  const timer=setInterval(tick,60000);
  timer.unref();
  void tick();
  return ()=>{stopped=true;clearInterval(timer);};
}
