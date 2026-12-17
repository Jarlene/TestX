import './styles/base.css';
import './styles/layout.css';
import './styles/views.css';
import { createApp, type AppOptions, type VisibilityDocumentLike } from './app/App';
import { exposeDebugPort, exposeTestDriver } from './app/DebugPort';

const app = createApp({
  window: window as unknown as NonNullable<AppOptions['window']>,
  document: document as unknown as VisibilityDocumentLike,
});

void app.start().catch((error: unknown) => {
  console.error(error);
});

if (import.meta.env.DEV || __TEST_HOOKS__) {
  exposeDebugPort(globalThis as unknown as Record<string, unknown>, app, {
    isDev: import.meta.env.DEV,
    testHooks: __TEST_HOOKS__,
  });
}

if (__TEST_HOOKS__) {
  exposeTestDriver(globalThis as unknown as Record<string, unknown>, app, {
    isDev: import.meta.env.DEV,
    testHooks: __TEST_HOOKS__,
  });
}
