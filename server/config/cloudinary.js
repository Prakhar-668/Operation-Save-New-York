const cloudinary = require('cloudinary').v2;
const AppError = require('../utils/AppError');
const { getOutboundHttpsAgent } = require('../utils/proxyAgent');

const configureCloudinary = (env) => {
  if (!env?.IS_CLOUDINARY_CONFIGURED) {
    return false;
  }

  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });

  return true;
};

const uploadBufferToCloudinary = (file, env) =>
  new Promise((resolve, reject) => {
    if (!configureCloudinary(env)) {
      return reject(
        new AppError(
          'Cloudinary image storage is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
          503
        )
      );
    }

    const uploadOptions = {
      folder: 'osny/incidents',
      resource_type: 'image',
    };
    const outboundAgent = getOutboundHttpsAgent();
    if (outboundAgent) {
      uploadOptions.agent = outboundAgent;
    }

    const uploadStream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (error, result) => {
        if (error) {
          if (error.http_code === 403 || /status code - 403\b/i.test(error.message || '')) {
            return reject(
              new AppError(
                'Cloudinary rejected the upload (HTTP 403 Forbidden: missing create/upload permission). Check Cloudinary Console -> Settings -> API Keys and use an API Key with upload/create permissions.',
                502
              )
            );
          }
          const detail =
            error.message ||
            error.errors?.find((item) => item?.message)?.message ||
            (error.code ? `Cloudinary upload failed (${error.code})` : '');
          return reject(
            new AppError(detail || 'Failed to upload image to Cloudinary', 502)
          );
        }
        if (!result?.secure_url || !result?.public_id) {
          return reject(new AppError('Invalid response received from Cloudinary', 502));
        }
        return resolve({
          url: result.secure_url,
          publicId: result.public_id,
          originalName: file.originalname || '',
          mimeType: file.mimetype || '',
          size: file.size || 0,
        });
      }
    );

    uploadStream.end(file.buffer);
  });

const uploadIncidentImagesToCloudinary = async (files, env) => {
  if (!Array.isArray(files) || files.length === 0) {
    return [];
  }

  if (!env?.IS_CLOUDINARY_CONFIGURED) {
    throw new AppError(
      'Cloudinary image storage is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      503
    );
  }

  const uploaded = [];
  try {
    for (const file of files) {
      const result = await uploadBufferToCloudinary(file, env);
      uploaded.push(result);
    }
    return uploaded;
  } catch (err) {
    if (uploaded.length > 0) {
      await deleteCloudinaryImages(
        uploaded.map((item) => item.publicId),
        env
      );
    }
    throw err;
  }
};

const deleteCloudinaryImages = async (publicIds = [], env) => {
  if (!Array.isArray(publicIds) || publicIds.length === 0) {
    return;
  }
  if (!configureCloudinary(env)) {
    return;
  }

  const destroyOptions = { resource_type: 'image' };
  const outboundAgent = getOutboundHttpsAgent();
  if (outboundAgent) {
    destroyOptions.agent = outboundAgent;
  }

  await Promise.allSettled(
    publicIds
      .filter(Boolean)
      .map((publicId) => cloudinary.uploader.destroy(publicId, destroyOptions))
  );
};

module.exports = {
  cloudinary,
  configureCloudinary,
  uploadBufferToCloudinary,
  uploadIncidentImagesToCloudinary,
  deleteCloudinaryImages,
};
