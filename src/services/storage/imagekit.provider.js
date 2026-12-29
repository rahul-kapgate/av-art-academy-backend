import { randomUUID } from "node:crypto";
import { toFile } from "@imagekit/nodejs";
import { imagekit } from "../imagekit/imagekit.client.js";

const account = "media-library";
const request = { timeout: 60000, maxRetries: 0 };
const allowedPath = /^\/(resources\/images|mock-tests\/questions|pyq\/questions|videos\/thumbnails|users\/avatars)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

function endpoint() {
  const url = new URL(process.env.IMAGEKIT_URL_ENDPOINT);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid ImageKit delivery endpoint");
  }
  return url.href;
}

const shared = /^\/question-images\/[a-f0-9]{64}\.(jpg|png|webp)$/;
function checkedPath(object) {
  if (object.storageBucket !== account || (!allowedPath.test(object.objectKey) && !shared.test(object.objectKey))) {
    throw new Error("Unexpected ImageKit object location");
  }
  return object.objectKey;
}

export function createImageLocation(id, extension, namespace) {
  endpoint();
  const object = {
    storageProvider: "imagekit",
    storageBucket: account,
    objectKey: `/${namespace}/${id}/${randomUUID()}.${extension}`,
  };
  checkedPath(object);
  return object;
}

function imageUrl(object, signed = false) {
  const url = imagekit.helper.buildSrc({
    src: checkedPath(object),
    urlEndpoint: endpoint(),
    ...(signed ? { signed: true, expiresIn: 300 } : {}),
  });
  if (!url) throw new Error("Unable to build ImageKit URL");
  return url;
}

export const imagekitProvider = {
  async uploadFile(object, bytes, mimeType) {
    const path = checkedPath(object);
    const slash = path.lastIndexOf("/");
    const name = path.slice(slash + 1);
    const result = await imagekit.files.upload({
      file: await toFile(bytes, name, { type: mimeType }),
      fileName: name,
      folder: path.slice(0, slash),
      isPrivateFile: true,
      useUniqueFileName: false,
      overwriteFile: false,
      responseFields: ["isPrivateFile"],
    }, request);
    if (!result.fileId || result.filePath !== path || result.isPrivateFile !== true) {
      throw new Error("Unexpected ImageKit upload response");
    }
    return { imagekitFileId: result.fileId, imageUrl: imageUrl(object) };
  },

  async getSignedUrl(object) {
    return imageUrl(object, true);
  },

  // The durable queue records a known, unique path BEFORE the upload.
  // Find the exact file by path even if the process died before saving its fileId.
  async deleteFile(object) {
    if (shared.test(object.objectKey)) return; // Shared assets require separate garbage collection.
    const path = checkedPath(object);
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    const limit = 100;
    for (let skip = 0; ; skip += limit) {
      const files = await imagekit.assets.list({ path: folder, type: "file", limit, skip }, request);
      const file = files.find(item => item.filePath === path);
      if (file) {
        if (!file.fileId) throw new Error("ImageKit asset ID missing");
        try {
          await imagekit.files.delete(file.fileId, request);
        } catch (error) {
          if (error.status !== 404) throw error;
        }
        return;
      }
      if (files.length < limit) return;
    }
  },
};

import { createHash } from "node:crypto";
export async function sharedImage(bytes, mimeType) {
  const ext = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[mimeType];
  if (!ext) throw Error("Unsupported question image");
  const name = createHash("sha256").update(bytes).digest("hex")+"."+ext;
  const object = {storageProvider:"imagekit",storageBucket:account,objectKey:"/question-images/"+name};
  const find = async () => {
    const items = await imagekit.assets.list({path:"/question-images/",name,type:"file",limit:100},request);
    const item = items.find(x=>x.filePath===object.objectKey);
    if (!item) return null;
    if (!item.fileId || item.isPrivateFile!==true || item.size!==bytes.length) throw Error("Unexpected shared asset metadata "+name);
    return {...object,imagekitFileId:item.fileId,imageUrl:imageUrl(object)};
  };
  const existing=await find().catch(e=>{if(e.status!==404) throw e; return null});
  if(existing) return existing;
  try {return {...object,...await imagekitProvider.uploadFile(object,bytes,mimeType)}}
  catch(e){const retry=await find();if(retry)return retry;throw e}
}
