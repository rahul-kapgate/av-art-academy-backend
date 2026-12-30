import {enrollmentAccessStatus} from "../enrollment/enrollment.pricing.js";

export function studentView(row,enrollment,now=new Date()){
  const {id,title,startsAt,endsAt,slug,status}=row;
  const access=enrollmentAccessStatus(enrollment,now);
  const allowed=status==="published"&&access==="active";
  const ended=now>=endsAt;
  return {id,title,startsAt,endsAt,slug,status,access,
    pendingOrder:enrollment.source==="purchase"&&access==="pending",
    join:allowed&&!ended&&!!row.meetingUrl,
    replay:allowed&&ended&&!!row.recordingUrl,
    slides:allowed&&ended&&!!row.slidesUrl};
}
export function privateLink(row,enrollment,action,now=new Date()){
  const view=studentView(row,enrollment,now);
  switch(action){
    case "join":return view.join?row.meetingUrl:null;
    case "slides":return view.slides?row.slidesUrl:null;
    case "replay":return view.replay?row.recordingUrl:null;
    default:return null;
  }
}
