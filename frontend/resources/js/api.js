/**
 * Error thrown by `api` when the backend answers with an error code.
 */
export class ApiError extends Error {
    constructor(code, status) {
        super(code);
        this.code = code;
        this.status = status;
    }
}

/**
 * Small wrapper around fetch for the JSON api.
 *
 * @param {string} method - HTTP method.
 * @param {string} url - Url below /api, e.g. "/auth/login".
 * @param {Object} [body] - Sent as JSON.
 * @returns {Promise<Object>} The parsed answer.
 * @throws {ApiError} If the status is not 2xx. `code` is the error code of the backend.
 */
export async function api(method, url, body) {
    const response = await fetch("/api" + url, {
        method,
        headers: body !== undefined ? {"Content-Type": "application/json"} : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: "same-origin",
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new ApiError(json.error ?? "server_error", response.status);
    }
    return json;
}
