// Executes a social-media endpoint: validation -> provider -> real JSON -> request log.
import { ensureSynced, getEndpointRow } from '../database/sync.js';
import { assertRateLimit, logRequest } from '../services/usageService.js';
import { validateTargetUrl } from '../utils/urlSafety.js';
import { ApiError, errorBody } from '../utils/response.js';
import config from '../utils/config.js';

export function executeEndpoint(ep) {
  return async (req, res, next) => {
    let row;
    try {
      await ensureSynced();
      row = getEndpointRow(ep.slug);
    } catch (err) { return next(err); }

    const { userId, apiKeyId, source } = req.apiAuth;
    let status = 200; let errorCode = null; let data = null; let errMessage = null; let errDetails;
    let rate = null; let targetHost = null;

    try {
      rate = await assertRateLimit({ apiKeyId, userId, limit: config.rateLimitPerMinute });
      if (row && ['maintenance', 'disabled'].includes(row.status)) {
        throw new ApiError(503, 'ENDPOINT_UNAVAILABLE', `Endpoint ini sedang ${row.status}`);
      }
      const target = validateTargetUrl(req.query.url, ep.allowedDomains);
      targetHost = target.hostname;
      if (ep.validate) ep.validate(target.href);
      if (!ep.isConfigured()) {
        throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED',
          `Belum ada provider yang dikonfigurasi untuk ${ep.name} di server ini. Dibutuhkan: ${ep.envVars.filter((v) => !process.env[v]).join(', ')}`);
      }
      data = await ep.run(target.href);
    } catch (err) {
      if (err instanceof ApiError) {
        status = err.status; errorCode = err.code; errMessage = err.message; errDetails = err.details;
      } else {
        console.error(`[v1] ${req.id} ${ep.slug} unexpected error:`, err?.message || err);
        status = 500; errorCode = 'INTERNAL_ERROR'; errMessage = 'Terjadi kesalahan tak terduga saat memproses request';
      }
    }

    const responseTime = Date.now() - req.startTime;
    try {
      await logRequest({
        requestId: req.id, userId, apiKeyId, endpointId: row?.id, endpointSlug: ep.slug, route: ep.route, method: req.method, source,
        statusCode: status, success: status < 400, responseTime, errorCode, targetHost
      });
    } catch (err) {
      console.error(`[v1] ${req.id} failed to write request log:`, err.message);
    }

    res.setHeader('X-Response-Time', `${responseTime}ms`);
    if (rate) { res.setHeader('X-RateLimit-Limit', rate.limit); res.setHeader('X-RateLimit-Remaining', rate.remaining); }
    if (status >= 400) {
      const body = errorBody(req, errorCode, errMessage, errDetails);
      body.meta.response_time = responseTime;
      return res.status(status).json(body);
    }
    return res.status(200).json({
      success: true, service: config.serviceName, data,
      meta: { request_id: req.id, response_time: responseTime, endpoint: ep.slug }
    });
  };
}
