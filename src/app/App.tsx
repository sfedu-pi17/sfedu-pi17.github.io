import '@mantine/core/styles.css';
import './App.css';

import { AppShell, Group, Paper, Title } from '@mantine/core';
import { useEffect, useState } from 'react';

import BackupImportDialog from '@/components/BackupImportDialog';
import ConnectingText from '@/components/ConnectingText';
import InstallPrompt from '@/components/InstallPrompt';
import SettingsMenu from '@/components/SettingsMenu';
import Timetable from '@/components/Timetable/index';
import WhatsNewModal from '@/components/WhatsNewModal';
import { useBackup } from '@/hooks/useBackup';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { useIsOnline } from '@/hooks/useIsOnline';
import { useRecords } from '@/hooks/useRecords';
import { useScheduleStatus } from '@/hooks/useScheduleStatus';
import { useVisualViewport } from '@/hooks/useVisualViewport';
import { dateKey } from '@/pkg/domain';
import { applyMotionSpeed, MOTION_SPEED_DEFAULT } from '@/pkg/motion';
import { DEFAULT_ARCHIVE_RETENTION } from '@/pkg/records';
import {
  INSTALL_PROMPT_MAX_DISMISSALS,
  loadAnimationSpeed,
  loadDataMemoryEnabled,
  loadInstallPromptDismissals,
  loadInstallPromptShownAt,
  loadLiquidGlassEnabled,
  loadRecordsEnabled,
  resetSettings as resetStoredSettings,
  saveAnimationSpeed,
  saveDataMemoryEnabled,
  saveInstallPromptDismissals,
  saveInstallPromptShownAt,
  saveLiquidGlassEnabled,
  saveRecordsEnabled,
} from '@/pkg/storage';

const APP_NAME = import.meta.env.VITE_APP_NAME?.trim() || 'Расписание';

export default function App() {
  const isOnline = useIsOnline();
  const { isRefreshing } = useScheduleStatus();
  // Высота видимой области с учётом клавиатуры: по ней растягивается страница
  // редактирования задания, чтобы клавиатура не перекрывала поля и кнопку.
  useVisualViewport();
  // Записи по дисциплинам включаются из меню настроек; состояние нужно и шапке
  // (переключатель), и расписанию (значки у пар), поэтому живёт на уровне App
  // и сохраняется в localStorage.
  const [recordsEnabled, setRecordsEnabled] = useState(loadRecordsEnabled);
  const toggleRecords = () => {
    const next = !recordsEnabled;
    saveRecordsEnabled(next);
    setRecordsEnabled(next);
  };
  // Экран «Данные и память» тоже экспериментальный: его можно скрыть из меню,
  // не стирая данные. По умолчанию выключен, как и записи.
  const [dataMemoryEnabled, setDataMemoryEnabled] = useState(loadDataMemoryEnabled);
  const toggleDataMemory = () => {
    const next = !dataMemoryEnabled;
    saveDataMemoryEnabled(next);
    setDataMemoryEnabled(next);
  };
  const [liquidGlassEnabled, setLiquidGlassEnabled] = useState(loadLiquidGlassEnabled);
  const toggleLiquidGlass = () => {
    const next = !liquidGlassEnabled;
    saveLiquidGlassEnabled(next);
    setLiquidGlassEnabled(next);
  };
  const [animationSpeed, setAnimationSpeed] = useState(loadAnimationSpeed);
  const changeAnimationSpeed = (value: number) => {
    // Сначала применяем скорость: дочерние слои читают длительность при рендере.
    applyMotionSpeed(value);
    saveAnimationSpeed(value);
    setAnimationSpeed(value);
  };
  useEffect(() => {
    applyMotionSpeed(animationSpeed);
  }, [animationSpeed]);
  // Эффект включается атрибутом на корне, поэтому общий класс .glassSurface
  // работает в любом слое без проброса пропсов через всё дерево.
  useEffect(() => {
    if (liquidGlassEnabled) document.documentElement.dataset.liquidGlass = 'true';
    else delete document.documentElement.dataset.liquidGlass;
  }, [liquidGlassEnabled]);
  // Баннер установки предлагаем не чаще раза в день и не больше трёх раз:
  // данные в localStorage фиксируем только после закрытия баннера, а не при показе.
  const { canInstall, promptInstall } = useInstallPrompt();
  const [installDismissals, setInstallDismissals] = useState(loadInstallPromptDismissals);
  const [installShownAt] = useState(loadInstallPromptShownAt);
  // «Сегодня» фиксируем один раз при открытии: в рендере читать часы нельзя.
  const [installToday] = useState(() => dateKey(new Date()));
  const [installDismissedHere, setInstallDismissedHere] = useState(false);
  const dismissInstall = () => {
    const next = Math.min(installDismissals + 1, INSTALL_PROMPT_MAX_DISMISSALS);
    saveInstallPromptDismissals(next);
    saveInstallPromptShownAt(Date.now());
    setInstallDismissals(next);
    setInstallDismissedHere(true);
  };
  const installShownToday =
    installShownAt > 0 && dateKey(new Date(installShownAt)) === installToday;
  const showInstallPrompt =
    canInstall &&
    !installDismissedHere &&
    installDismissals < INSTALL_PROMPT_MAX_DISMISSALS &&
    !installShownToday;
  // Записи и срок автоочистки архива нужны и меню настроек, и расписанию, поэтому
  // состояние живёт здесь, а вниз уходит уже готовый набор операций.
  const recordsSel = useRecords();
  const enableRecords = () => {
    saveRecordsEnabled(true);
    setRecordsEnabled(true);
  };
  const resetSettings = () => {
    resetStoredSettings();
    setRecordsEnabled(false);
    setDataMemoryEnabled(false);
    setLiquidGlassEnabled(true);
    applyMotionSpeed(MOTION_SPEED_DEFAULT);
    setAnimationSpeed(MOTION_SPEED_DEFAULT);
    recordsSel.setRetention(DEFAULT_ARCHIVE_RETENTION);
  };
  // Копия пишет в хранилище в обход хуков, поэтому после импорта список
  // перечитывается, а если записей не было видно — ДЗ включаются.
  const backup = useBackup({
    onRecordsReload: recordsSel.reload,
    onEnableRecords: enableRecords,
  });
  // Вместо голубой крутилки в хедере показываем «Соединение…» при любом обновлении:
  // либо нет сети, либо идёт фоновая догрузка расписания (isRefreshing из источника данных).
  // По завершении возвращаем исходный заголовок «Расписание».
  const isConnecting = isRefreshing || !isOnline;
  return (
    <>
      <AppShell
        header={{ height: 'calc(48px + env(safe-area-inset-top, 0px))' }}
        padding="sm"
        withBorder={false}
      >
        <AppShell.Header className="appHeader">
          <Group justify="space-between" h="100%" px="md">
            <Group gap="xs">
              {isConnecting ? <ConnectingText /> : <Title order={3}>{APP_NAME}</Title>}
            </Group>
            <SettingsMenu
              recordsEnabled={recordsEnabled}
              onToggleRecords={toggleRecords}
              dataMemoryEnabled={dataMemoryEnabled}
              onToggleDataMemory={toggleDataMemory}
              liquidGlassEnabled={liquidGlassEnabled}
              onToggleLiquidGlass={toggleLiquidGlass}
              animationSpeed={animationSpeed}
              onChangeAnimationSpeed={changeAnimationSpeed}
              canInstall={canInstall}
              onInstall={() => void promptInstall()}
              archiveRetention={recordsSel.retention}
              onChangeArchiveRetention={recordsSel.setRetention}
              backup={backup}
              onResetRecords={recordsSel.reset}
              onReloadRecords={recordsSel.reload}
              onResetSettings={resetSettings}
            />
          </Group>
        </AppShell.Header>
        <AppShell.Main className="appMain">
          <Timetable recordsEnabled={recordsEnabled} recordsSel={recordsSel} />
        </AppShell.Main>
      </AppShell>
      <BackupImportDialog
        backup={backup.pending}
        busy={backup.busy}
        onApply={(mode) => void backup.applyImport(mode)}
        onCancel={backup.cancelImport}
      />
      {backup.error && (
        <Paper className="backupToast" role="alert" onClick={backup.dismissError}>
          {backup.error}
        </Paper>
      )}
      <WhatsNewModal />
      {showInstallPrompt && (
        <InstallPrompt onInstall={() => void promptInstall()} onDismiss={dismissInstall} />
      )}
    </>
  );
}
