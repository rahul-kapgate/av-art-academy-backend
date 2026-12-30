import {enrollmentAccessStatus} from "../enrollment/enrollment.pricing.js";

const JOIN_LEAD_MS = 10 * 60 * 1000;

export function studentView(row,enrollment,now=new Date()){
  const {id,title,startsAt,endsAt,slug,status}=row;
  const access=enrollmentAccessStatus(enrollment,now);
  const allowed=status==="published"&&access==="active";
  const ended=now>=endsAt;
  const canJoin=allowed&&!ended&&!!row.meetingUrl;
  const joinOpensAt=canJoin?new Date(startsAt.getTime()-JOIN_LEAD_MS):null;
  return {id,title,startsAt,endsAt,slug,status,access,
    pendingOrder:enrollment.source==="purchase"&&access==="pending",
    joinOpensAt,
    join:joinOpensAt!==null&&now>=joinOpensAt,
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
