const cloudinary = require("../configs/cloudinary");

const uploadIdentityDocument = (fileBuffer) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "whosabi/identity-documents",
        resource_type: "auto",
        type: "authenticated",
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve({
          publicId: result.public_id,
          resourceType: result.resource_type,
          format: result.format,
        });
      }
    );

    uploadStream.end(fileBuffer);
  });
};

module.exports = uploadIdentityDocument;
