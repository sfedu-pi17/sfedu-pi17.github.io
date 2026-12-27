import { Button, Group, Modal, Text } from '@mantine/core';

import { getMotionDurationMs } from '@/pkg/motion';

type ResetSettingsDialogProps = {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export default function ResetSettingsDialog({
  opened,
  onClose,
  onConfirm,
}: ResetSettingsDialogProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size="sm"
      radius="lg"
      withCloseButton={false}
      transitionProps={{ duration: getMotionDurationMs() }}
      overlayProps={{ backgroundOpacity: 0.55 }}
      title="Сбросить настройки?"
    >
      <Text size="sm" c="dimmed">
        Все настройки вернутся к значениям по умолчанию. Данные и задания не удалятся.
      </Text>
      <Group grow gap="sm" mt="lg">
        <Button variant="default" onClick={onClose}>
          Отмена
        </Button>
        <Button color="red" onClick={onConfirm}>
          Сбросить
        </Button>
      </Group>
    </Modal>
  );
}
