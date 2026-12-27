import { Button, Group, Modal, Text } from '@mantine/core';

import { getMotionDurationMs } from '@/pkg/motion';

export type DeleteRequest = { ids: string[] };

type RecordsConfirmDialogProps = {
  request: DeleteRequest | null;
  onConfirm: () => void;
  onCancel: () => void;
  title?: string;
  message?: string;
  zIndex?: number;
};

// Диалог подтверждения необратимого удаления. Закрывается по отмене, Esc, тапу
// по фону и системному «назад» — все пути ведут в onCancel.
export default function RecordsConfirmDialog({
  request,
  onConfirm,
  onCancel,
  title,
  message,
  zIndex,
}: RecordsConfirmDialogProps) {
  const count = request?.ids?.length ?? 0;
  return (
    <Modal
      opened={Boolean(request)}
      onClose={onCancel}
      centered
      size="sm"
      radius="lg"
      withCloseButton={false}
      transitionProps={{ duration: getMotionDurationMs() }}
      overlayProps={{ backgroundOpacity: 0.55 }}
      zIndex={zIndex}
      title={title ?? (count > 1 ? 'Удалить выбранные задания?' : 'Удалить задание?')}
    >
      <Text size="sm" c="dimmed">
        {message ??
          (count > 1
            ? `Будет удалено заданий: ${count}. Восстановить их не получится.`
            : 'Задание будет удалено без возможности восстановления.')}
      </Text>
      <Group grow gap="sm" mt="lg">
        <Button variant="default" onClick={onCancel}>
          Отмена
        </Button>
        <Button color="red" onClick={onConfirm}>
          Удалить
        </Button>
      </Group>
    </Modal>
  );
}
