import { handleDriveFolderRequest } from './_publicDrive.js';

export default async function handler(req, res) {
  return handleDriveFolderRequest(req, res);
}
