// Keep the download, the footer and the key page tied to the same fingerprint.
const fingerprint = "71063ECA0F111821D22540A4CE2467D174659B207BCCF6A9B009A54931BE44E5";
export const keyFilename = `Paul_Applegate_0x${fingerprint}_pub.asc`;
export const keyFingerprint = fingerprint.replace(/(.{4})(?=.)/g, "$1 ");
