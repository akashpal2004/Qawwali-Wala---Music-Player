import { handleDriveStreamRequest } from './_publicDrive.js';

export default async function handler(req, res) {
  return handleDriveStreamRequest(req, res);
}
