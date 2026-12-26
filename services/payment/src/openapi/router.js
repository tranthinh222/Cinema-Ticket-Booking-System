import { Router } from 'express';

/**
 * Serves OpenAPI 3.1 JSON at /openapi.json and Swagger UI assets under /docs/.
 */
export function createDocumentationRouter({ serverUrl } = {}) {
  const router = Router({ strict: true });
  let documentPromise;
  let swaggerPromise;

  router.get('/openapi.json', async (_req, res) => {
    documentPromise ??= import('./document.js')
      .then(({ generateOpenApiDocument }) => generateOpenApiDocument({ serverUrl }))
      .catch((error) => {
        documentPromise = undefined;
        throw error;
      });
    res.json(await loadDocumentation(documentPromise));
  });

  router.get('/docs', (req, res) => res.redirect(`${req.baseUrl}/docs/`));
  router.use('/docs', async (req, res, next) => {
    swaggerPromise ??= import('swagger-ui-express')
      .then(({ default: swaggerUi }) => {
        const ui = Router();
        ui.use(...swaggerUi.serve);
        ui.get('/', swaggerUi.setup(null, { swaggerOptions: { url: '../openapi.json' } }));
        return ui;
      })
      .catch((error) => {
        swaggerPromise = undefined;
        throw error;
      });
    const ui = await loadDocumentation(swaggerPromise);
    ui(req, res, next);
  });

  return router;
}

async function loadDocumentation(promise) {
  try {
    return await promise;
  } catch (cause) {
    if (cause.code !== 'ERR_MODULE_NOT_FOUND') throw cause;
    const error = new Error('Documentation dependencies are unavailable', { cause });
    error.status = 503;
    error.code = 'DOCS_UNAVAILABLE';
    throw error;
  }
}
