const { v2: cloudinary } = require('cloudinary');

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || '';
const API_KEY = process.env.CLOUDINARY_API_KEY || '';
const API_SECRET = process.env.CLOUDINARY_API_SECRET || '';

cloudinary.config({
  cloud_name: CLOUD_NAME,
  api_key: API_KEY,
  api_secret: API_SECRET,
  secure: true,
});

function isCloudinaryConfigured() {
  return Boolean(CLOUD_NAME && API_KEY && API_SECRET);
}

function isCloudinaryUrl(url) {
  return typeof url === 'string' && url.includes('res.cloudinary.com/') && url.includes(`/${CLOUD_NAME}/`);
}

function extractPublicId(url) {
  if (!isCloudinaryUrl(url)) return '';
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/upload/');
    if (parts.length < 2) return '';
    // Strip optional version segment v123456/ and file extension
    const afterUpload = parts[1].replace(/^v\d+\//, '');
    return afterUpload.replace(/\.[^/.]+$/, '');
  } catch {
    return '';
  }
}

function uploadBuffer(buffer, folder = 'thihariya-rent/listings', filenameHint = '') {
  return new Promise((resolve, reject) => {
    const opts = {
      folder,
      resource_type: 'image',
      overwrite: true,
      transformation: [{ quality: 'auto:good', fetch_format: 'auto' }],
    };
    if (filenameHint) opts.public_id = filenameHint;
    const stream = cloudinary.uploader.upload_stream(opts, (err, res) => {
      if (err) return reject(err);
      resolve({ url: res.secure_url, public_id: res.public_id });
    });
    stream.end(buffer);
  });
}

async function uploadLocalFile(filePath, folder = 'thihariya-rent/seed', publicId = '') {
  const opts = {
    folder,
    resource_type: 'image',
    overwrite: true,
    transformation: [{ quality: 'auto:good', fetch_format: 'auto' }],
  };
  if (publicId) opts.public_id = publicId;
  const res = await cloudinary.uploader.upload(filePath, opts);
  return { url: res.secure_url, public_id: res.public_id };
}

async function deleteByUrl(url) {
  const pid = extractPublicId(url);
  if (!pid) return false;
  try {
    await cloudinary.uploader.destroy(pid, { resource_type: 'image' });
    return true;
  } catch (err) {
    console.warn('Cloudinary delete failed:', pid, err.message);
    return false;
  }
}

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  isCloudinaryUrl,
  uploadBuffer,
  uploadLocalFile,
  deleteByUrl,
};
