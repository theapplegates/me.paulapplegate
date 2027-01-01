// Keep the download, the footer and the key page tied to the same fingerprint.
const fingerprint =
  "B15E27B535F8FB48232F183D8E47427299AFEB5243C10E5D136A5A023DEE9529";
export const keyFilename = `Paul_Applegate_0x${fingerprint}_pub.asc`;
export const keyFingerprint = fingerprint.replace(/(.{4})(?=.)/g, "$1 ");
