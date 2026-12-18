const askAssistant = async (message, filters = null) => {
  const assistantUrl = process.env.ASSISTANT_URL;
  const assistantApiKey = process.env.ASSISTANT_API_KEY;

  if (!assistantUrl || !assistantApiKey) {
    const error = new Error("Assistant configuration is missing.");
    error.statusCode = 500;
    throw error;
  }

  const baseUrl = assistantUrl.replace(/\/+$/, "");

  let response;

  try {
    response = await fetch(`${baseUrl}/assistant/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": assistantApiKey,
      },
      body: JSON.stringify({ message, filters }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      const timeoutError = new Error("The assistant request timed out.");
      timeoutError.statusCode = 504;
      throw timeoutError;
    }

    const serviceError = new Error("The assistant service is unavailable.");
    serviceError.statusCode = 503;
    throw serviceError;
  }

  if (!response.ok) {
    const error = new Error("The assistant could not process your request.");

    error.statusCode =
      response.status === 429 || response.status >= 500 ? 503 : 502;

    throw error;
  }

  try {
    return await response.json();
  } catch (error) {
    const invalidResponseError = new Error(
      "The assistant returned an invalid response."
    );
    invalidResponseError.statusCode = 502;
    throw invalidResponseError;
  }
};

module.exports = askAssistant;