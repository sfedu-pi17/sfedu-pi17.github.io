import './SettingsMenu.css';

import {
  ActionIcon,
  Group,
  Modal,
  Slider,
  Switch,
  Title,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import {
  IconArrowLeft,
  IconCheck,
  IconChecklist,
  IconDatabase,
  IconDeviceLaptop,
  IconDownload,
  IconDroplet,
  IconGauge,
  IconMoon,
  IconSettings,
  IconSun,
} from '@tabler/icons-react';

import { useBackScreen } from '@/hooks/useBackScreen';
import type { BackupController } from '@/hooks/useBackup';
import {
  MOTION_SPEED_MAX,
  MOTION_SPEED_MIN,
  MOTION_SPEED_STEP,
  motionDurationMsForSpeed,
} from '@/pkg/motion';
import type { ArchiveRetention, ColorSchemeValue } from '@/pkg/types';

import MemoryScreen from './MemoryScreen';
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
};

const THEME_OPTIONS: Array<{
  value: ColorSchemeValue;
  label: string;
  icon: typeof IconSun;
}> = [
  { value: 'auto', label: 'Системная', icon: IconDeviceLaptop },
  { value: 'light', label: 'Светлая', icon: IconSun },
  { value: 'dark', label: 'Тёмная', icon: IconMoon },
];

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
}: SettingsMenuProps) {
  const [opened, openMenu, closeMenu] = useBackScreen<boolean>({ slide: true });
  const [memoryOpen, openMemory, closeMemory] = useBackScreen<boolean>({ slide: true });
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const isLight = useComputedColorScheme('light') === 'light';

  const close = () => {
    closeMenu();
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
              <div className="settingsSectionTitle">Тема оформления</div>
              <div className="settingsCard">
                {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                  <SettingsRow
                    key={value}
                    icon={<Icon size={20} />}
                    title={label}
                    right={
                      colorScheme === value ? (
                        <IconCheck size={20} className="settingsCheck" />
                      ) : null
                    }
                    onClick={() => setColorScheme(value)}
                  />
                ))}
              </div>
            </section>

            <section>
              <div className="settingsSectionTitle">Анимации</div>
              <div className="settingsCard">
                <div className="settingsSliderRow">
                  <span className="settingsRowIcon">
                    <IconGauge size={20} />
                  </span>
                  <div className="settingsSliderContent">
                    <div className="settingsSliderHead">
                      <span className="settingsRowTitle">Скорость анимации</span>
                      <span className="settingsSliderValue">
                        {motionDurationMsForSpeed(animationSpeed)} мс
                      </span>
                    </div>
                    <Slider
                      min={MOTION_SPEED_MIN}
                      max={MOTION_SPEED_MAX}
                      step={MOTION_SPEED_STEP}
                      value={animationSpeed}
                      onChange={onChangeAnimationSpeed}
                      label={null}
                      thumbLabel="Скорость анимации"
                      thumbValueText={(value) => `${motionDurationMsForSpeed(value)} мс`}
                      size="md"
                    />
                    <div className="settingsSliderScale">
                      <span>Медленно</span>
                      <span>Быстро</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section>
              <div className="settingsSectionTitle">Экспериментальные функции</div>
              <div className="settingsCard">
                <SettingsRow
                  icon={<IconChecklist size={20} />}
                  title="Задания по дисциплинам"
                  description="Задания, дедлайны и блоки"
                  right={
                    <Switch
                      checked={recordsEnabled}
                      onChange={onToggleRecords}
                      aria-label="Задания по дисциплинам"
                      size="md"
                    />
                  }
                />
                <SettingsRow
                  icon={<IconDatabase size={20} />}
                  title="Данные и память"
                  description="Экран памяти, очистки и резервной копии"
                  right={
                    <Switch
                      checked={dataMemoryEnabled}
                      onChange={onToggleDataMemory}
                      aria-label="Данные и память"
                      size="md"
                    />
                  }
                />
                <SettingsRow
                  icon={<IconDroplet size={20} />}
                  title="Жидкое стекло"
                  description="Стеклянный эффект на плавающих панелях"
                  right={
                    <Switch
                      checked={liquidGlassEnabled}
                      onChange={onToggleLiquidGlass}
                      aria-label="Жидкое стекло"
                      size="md"
                    />
                  }
                />
              </div>
            </section>

            {dataMemoryEnabled && (
              <section>
                <div className="settingsSectionTitle">Данные</div>
                <div className="settingsCard">
                  <SettingsRow
                    icon={<IconDatabase size={20} />}
                    title="Данные и память"
                    description="Кэш, настройки, задания и резервная копия"
                    chevron
                    onClick={() => openMemory(true)}
                  />
                </div>
              </section>
            )}

            {canInstall && (
              <section>
                <div className="settingsSectionTitle">Приложение</div>
                <div className="settingsCard">
                  <SettingsRow
                    icon={<IconDownload size={20} />}
                    title="Установить app"
                    description="Быстрый запуск и офлайн-режим"
                    onClick={onInstall}
                  />
                </div>
              </section>
            )}
          </div>
        </div>
      </Modal>

      <MemoryScreen
        opened={Boolean(memoryOpen)}
        onClose={closeMemory}
        backup={backup}
        onResetRecords={onResetRecords}
        onReloadRecords={onReloadRecords}
        archiveRetention={archiveRetention}
        onChangeArchiveRetention={onChangeArchiveRetention}
      />
    </>
  );
}
