import { Router } from 'express';

export function createDocumentationRouter(registerModules = []) {
  const router = Router({ strict: true });
  let documentPromise;
  let swaggerPromise;

  router.get('/openapi.json', async (req, res) => {
    documentPromise ??= import('./document.js')
      .then(({ generateOpenApiDocument }) => generateOpenApiDocument(registerModules));
    res.json(await loadDocumentation(documentPromise));
  });

  router.get('/docs', (req, res) => res.redirect(`${req.baseUrl}/docs/`));
  router.use('/docs', async (req, res, next) => {
    swaggerPromise ??= import('swagger-ui-express').then(({ default: swaggerUi }) => {
      const ui = Router();
      ui.use(...swaggerUi.serve);
      ui.get('/', swaggerUi.setup(null, { swaggerOptions: { url: '../openapi.json' } }));
      return ui;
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
    throw error;
  }
}
