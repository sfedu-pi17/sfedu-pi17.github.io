import '@/components/SettingsMenu/SettingsMenu.css';

import { ActionIcon, Group, Modal, Switch, Title } from '@mantine/core';
import { IconArrowLeft, IconChecklist, IconDatabase } from '@tabler/icons-react';

import SettingsRow from '@/components/SettingsMenu/SettingsRow';

type ExperimentalScreenProps = {
  opened: boolean;
  onClose: () => void;
  recordsEnabled: boolean;
  onToggleRecords: () => void;
  dataMemoryEnabled: boolean;
  onToggleDataMemory: () => void;
};

export default function ExperimentalScreen({
  opened,
  onClose,
  recordsEnabled,
  onToggleRecords,
  dataMemoryEnabled,
  onToggleDataMemory,
}: ExperimentalScreenProps) {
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
          <Title order={3}>Эксперименты</Title>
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
            </div>
          </section>
        </div>
      </div>
    </Modal>
  );
}
