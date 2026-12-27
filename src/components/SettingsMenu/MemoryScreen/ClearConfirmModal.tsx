import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';

import { getMotionDurationMs } from '@/pkg/motion';

type ClearConfirmModalProps = {
  message: string | null;
  busy: boolean;
  backupBusy: boolean;
  onBackup: () => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ClearConfirmModal({
  message,
  busy,
  backupBusy,
  onBackup,
  onConfirm,
  onCancel,
}: ClearConfirmModalProps) {
  return (
    <Modal
      opened={message !== null}
      onClose={onCancel}
      centered
      size="sm"
      radius="lg"
      withCloseButton={false}
      transitionProps={{ duration: getMotionDurationMs() }}
      overlayProps={{ backgroundOpacity: 0.55 }}
      title="Удалить данные?"
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {message ?? ''}
        </Text>
        <Text size="sm">Настройки и задания хранятся только на этом устройстве.</Text>
        <Button
          variant="default"
          leftSection={<IconDownload size={16} />}
          loading={backupBusy}
          disabled={busy}
          onClick={onBackup}
        >
          Скачать резервную копию
        </Button>
      </Stack>
      <Group grow gap="sm" mt="lg">
        <Button variant="default" onClick={onCancel} disabled={busy}>
          Отмена
        </Button>
        <Button color="red" onClick={onConfirm} loading={busy}>
          Удалить
        </Button>
      </Group>
    </Modal>
  );
}
