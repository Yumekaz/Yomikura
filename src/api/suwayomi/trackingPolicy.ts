import type { ProgressBackend } from "./backendIdentity";
import type { ExperiencePreferences } from "../../stores/experiencePreferences";

export const trackingKey=(backend:ProgressBackend,profile:string)=>
  JSON.stringify([backend.key,backend.libraryId,profile]);
export function trackerPolicy(backend:ProgressBackend,settings:{activeProfileId:string;experience?: Pick<ExperiencePreferences,"trackingPolicies">}) {
  const policies=settings.experience?.trackingPolicies;
  const scoped=policies?.[trackingKey(backend,settings.activeProfileId)];
  return {
    automaticProgress: scoped?.automaticProgress ?? (policies?.[backend.key]?.automaticProgress!==false),
    manualProgress: scoped?.manualProgress===true,
  };
}
