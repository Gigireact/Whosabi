const generateProviderProfile = async (profileData) => {
  const profileBuilderUrl = process.env.PROFILE_BUILDER_URL;
  const profileBuilderApiKey = process.env.PROFILE_BUILDER_API_KEY;

  if (!profileBuilderUrl || !profileBuilderApiKey) {
    const error = new Error(
      "Profile Builder configuration is missing."
    );
    error.statusCode = 500;
    throw error;
  }

  const baseUrl = profileBuilderUrl.replace(/\/+$/, "");

  let response;

  try {
    response = await fetch(
      `${baseUrl}/api/v1/profiles/generate`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": profileBuilderApiKey,
        },
        body: JSON.stringify(profileData),
        signal: AbortSignal.timeout(15000),
      }
    );
  } catch (error) {
    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      const timeoutError = new Error(
        "Profile generation timed out."
      );
      timeoutError.statusCode = 504;
      throw timeoutError;
    }

    const serviceError = new Error(
      "Profile Builder service is unavailable."
    );
    serviceError.statusCode = 503;
    throw serviceError;
  }

  if (!response.ok) {
    const error = new Error(
      "Profile Builder could not generate the profile."
    );

    if (response.status === 401) {
      error.statusCode = 502;
    } else if (response.status === 422) {
      error.statusCode = 400;
    } else if (response.status === 503 || response.status >= 500) {
      error.statusCode = 503;
    } else {
      error.statusCode = 502;
    }

    throw error;
  }

  try {
    return await response.json();
  } catch (error) {
    const invalidResponseError = new Error(
      "Profile Builder returned an invalid response."
    );
    invalidResponseError.statusCode = 502;
    throw invalidResponseError;
  }
};

module.exports = generateProviderProfile;
