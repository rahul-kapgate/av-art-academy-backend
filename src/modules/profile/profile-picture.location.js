export const avatarLocation = ({ storageProvider, storageBucket, objectKey }) =>
  objectKey ? { storageProvider, storageBucket, objectKey } : null;
