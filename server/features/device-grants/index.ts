// Public door of the device-grants feature (M26, decision 0066). Other code imports from here only.
export { createDeviceGrant, deleteOldDeviceGrants, deviceActor, pollDeviceGrant } from "./device-grants.service";
export type { DevicePollResult } from "./device-grants.service";
export { uploadTokenInvalidError } from "./device-grants.errors";
export { uploadCourse } from "./upload.service";
