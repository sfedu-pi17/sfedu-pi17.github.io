import './index.css';
import './glass.css';

import { MantineProvider } from '@mantine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';

import { ScheduleStatusProvider } from '@/components/ScheduleStatusProvider';
import { ThemeColorMeta } from '@/components/ThemeColorMeta';
import { applyMotionSpeed } from '@/pkg/motion';
import { deliverBackupFile } from '@/pkg/pendingBackup';
import { loadAnimationSpeed } from '@/pkg/storage';
import { theme } from '@/pkg/theme';

import App from './App';

applyMotionSpeed(loadAnimationSpeed());

registerSW({ immediate: true });

// File Handling: Chromium запускает установленную PWA с файлом .sfusch и
// отдаёт его здесь. До вызова setConsumer браузер придерживает запуск, поэтому
// файл не потеряется, даже если React ещё не смонтировался.
window.launchQueue?.setConsumer((params) => {
  const handle = params.files[0];
  if (!handle) return;
  void handle
    .getFile()
    .then(deliverBackupFile)
    .catch(() => {
      // Файл мог исчезнуть между запуском и чтением — ручной импорт остаётся.
    });
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <ThemeColorMeta />
      <ScheduleStatusProvider>
        <App />
      </ScheduleStatusProvider>
    </MantineProvider>
  </StrictMode>,
);
