import './SettingsMenu.css';

import {
  ActionIcon,
  Group,
  Modal,
  Title,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import {
  IconArrowLeft,
  IconDatabase,
  IconDownload,
  IconFlask,
  IconPalette,
  IconRefresh,
  IconSettings,
} from '@tabler/icons-react';

import { useBackScreen } from '@/hooks/useBackScreen';
import type { BackupController } from '@/hooks/useBackup';
import type { ArchiveRetention } from '@/pkg/types';

import AppearanceScreen from './AppearanceScreen';
import ExperimentalScreen from './ExperimentalScreen';
import MemoryScreen from './MemoryScreen';
import ResetSettingsDialog from './ResetSettingsDialog';
import SettingsRow from './SettingsRow';

type SettingsMenuProps = {
  recordsEnabled: boolean;
  onToggleRecords: () => void;
  dataMemoryEnabled: boolean;
  onToggleDataMemory: () => void;
  liquidGlassEnabled: boolean;
  onToggleLiquidGlass: () => void;
  animationSpeed: number;
  onChangeAnimationSpeed: (value: number) => void;
  canInstall: boolean;
  onInstall: () => void;
  archiveRetention: ArchiveRetention;
  onChangeArchiveRetention: (value: ArchiveRetention) => void;
  backup: BackupController;
  onResetRecords: () => void;
  onReloadRecords: () => void | Promise<void>;
  onResetSettings: () => void;
};

export default function SettingsMenu({
  recordsEnabled,
  onToggleRecords,
  dataMemoryEnabled,
  onToggleDataMemory,
  liquidGlassEnabled,
  onToggleLiquidGlass,
  animationSpeed,
  onChangeAnimationSpeed,
  canInstall,
  onInstall,
  archiveRetention,
  onChangeArchiveRetention,
  backup,
  onResetRecords,
  onReloadRecords,
  onResetSettings,
}: SettingsMenuProps) {
  const [opened, openMenu, closeMenu] = useBackScreen<boolean>({ slide: true });
  const [appearanceOpen, openAppearance, closeAppearance] = useBackScreen<boolean>({ slide: true });
  const [experimentalOpen, openExperimental, closeExperimental] = useBackScreen<boolean>({
    slide: true,
  });
  const [memoryOpen, openMemory, closeMemory] = useBackScreen<boolean>({ slide: true });
  const [resetOpen, openReset, closeReset] = useBackScreen<boolean>();
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const isLight = useComputedColorScheme('light') === 'light';

  const close = () => {
    closeMenu();
  };

  const confirmReset = () => {
    setColorScheme('auto');
    onResetSettings();
    closeReset();
  };

  return (
    <>
      <ActionIcon
        size="xl"
        color={isLight ? 'dark' : 'gray'}
        variant="transparent"
        aria-label="Настройки"
        onClick={() => openMenu(true)}
      >
        <IconSettings size={20} />
      </ActionIcon>

      <Modal
        opened={Boolean(opened)}
        onClose={close}
        fullScreen
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
        title={
          <Group gap="xs" wrap="nowrap" w="100%">
            <ActionIcon variant="subtle" color="gray" size={36} onClick={close} aria-label="Назад">
              <IconArrowLeft size={24} />
            </ActionIcon>
            <Title order={3}>Настройки</Title>
          </Group>
        }
        classNames={{
          content: 'settingsScreenContent',
          header: 'settingsScreenHeader',
          body: 'settingsScreenBody',
        }}
      >
        <div className="settingsLayout">
          <div className="settingsScroll">
            <section>
              <div className="settingsCard">
                <SettingsRow
                  icon={<IconPalette size={20} />}
                  title="Внешний вид"
                  chevron
                  onClick={() => openAppearance(true)}
                />
                {dataMemoryEnabled && (
                  <SettingsRow
                    icon={<IconDatabase size={20} />}
                    title="Данные и память"
                    chevron
                    onClick={() => openMemory(true)}
                  />
                )}
                {canInstall && (
                  <SettingsRow
                    icon={<IconDownload size={20} />}
                    title="Установить app"
                    onClick={onInstall}
                  />
                )}
                <SettingsRow
                  icon={<IconFlask size={20} />}
                  title="Экспериментальные функции"
                  chevron
                  onClick={() => openExperimental(true)}
                />
                <SettingsRow
                  icon={<IconRefresh size={20} />}
                  title="Сбросить настройки"
                  onClick={() => openReset(true)}
                />
              </div>
            </section>
          </div>
        </div>
      </Modal>

      <AppearanceScreen
        opened={Boolean(appearanceOpen)}
        onClose={closeAppearance}
        colorScheme={colorScheme}
        onColorSchemeChange={setColorScheme}
        liquidGlassEnabled={liquidGlassEnabled}
        onToggleLiquidGlass={onToggleLiquidGlass}
        animationSpeed={animationSpeed}
        onChangeAnimationSpeed={onChangeAnimationSpeed}
      />

      <ExperimentalScreen
        opened={Boolean(experimentalOpen)}
        onClose={closeExperimental}
        recordsEnabled={recordsEnabled}
        onToggleRecords={onToggleRecords}
        dataMemoryEnabled={dataMemoryEnabled}
        onToggleDataMemory={onToggleDataMemory}
      />

      <MemoryScreen
        opened={Boolean(memoryOpen)}
        onClose={closeMemory}
        backup={backup}
        onResetRecords={onResetRecords}
        onReloadRecords={onReloadRecords}
        archiveRetention={archiveRetention}
        onChangeArchiveRetention={onChangeArchiveRetention}
      />

      <ResetSettingsDialog
        opened={Boolean(resetOpen)}
        onClose={closeReset}
        onConfirm={confirmReset}
      />
    </>
  );
}
