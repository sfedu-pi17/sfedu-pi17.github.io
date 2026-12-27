import '@/components/SettingsMenu/SettingsMenu.css';

import { ActionIcon, Group, Modal, Slider, Switch, Title } from '@mantine/core';
import {
  IconArrowLeft,
  IconCheck,
  IconDeviceLaptop,
  IconDroplet,
  IconGauge,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';

import SettingsRow from '@/components/SettingsMenu/SettingsRow';
import {
  MOTION_SPEED_MAX,
  MOTION_SPEED_MIN,
  MOTION_SPEED_STEP,
  motionDurationMsForSpeed,
} from '@/pkg/motion';
import type { ColorSchemeValue } from '@/pkg/types';

const THEME_OPTIONS: Array<{
  value: ColorSchemeValue;
  label: string;
  icon: typeof IconSun;
}> = [
  { value: 'auto', label: 'Системная', icon: IconDeviceLaptop },
  { value: 'light', label: 'Светлая', icon: IconSun },
  { value: 'dark', label: 'Тёмная', icon: IconMoon },
];

type AppearanceScreenProps = {
  opened: boolean;
  onClose: () => void;
  colorScheme: ColorSchemeValue;
  onColorSchemeChange: (value: ColorSchemeValue) => void;
  liquidGlassEnabled: boolean;
  onToggleLiquidGlass: () => void;
  animationSpeed: number;
  onChangeAnimationSpeed: (value: number) => void;
};

export default function AppearanceScreen({
  opened,
  onClose,
  colorScheme,
  onColorSchemeChange,
  liquidGlassEnabled,
  onToggleLiquidGlass,
  animationSpeed,
  onChangeAnimationSpeed,
}: AppearanceScreenProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      fullScreen
      withCloseButton={false}
      transitionProps={{ duration: 0 }}
      title={
        <Group gap="xs" wrap="nowrap" w="100%">
          <ActionIcon variant="subtle" color="gray" size={36} onClick={onClose} aria-label="Назад">
            <IconArrowLeft size={24} />
          </ActionIcon>
          <Title order={3}>Внешний вид</Title>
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
                    colorScheme === value ? <IconCheck size={20} className="settingsCheck" /> : null
                  }
                  onClick={() => onColorSchemeChange(value)}
                />
              ))}
            </div>
          </section>

          <section>
            <div className="settingsSectionTitle">Эффекты и анимации</div>
            <div className="settingsCard">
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
        </div>
      </div>
    </Modal>
  );
}
