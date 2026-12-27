import { Button, Modal, Stack, Text } from '@mantine/core';

import { getMotionDurationMs } from '@/pkg/motion';
import type { SharedItem } from '@/pkg/shareItem';
import type { Item } from '@/pkg/types';

type RecordsImportDialogProps = {
  shared: SharedItem | null;
  existing: Item | null;
  onCreate: () => void;
  onUpdate: () => void;
  onCancel: () => void;
};

// Импорт уже существующего задания не должен молча плодить дубли или затирать
// правки, поэтому спрашиваем: новая карточка, обновление старой или отмена.
// Esc, тап по фону и системный «назад» ведут в onCancel.
export default function RecordsImportDialog({
  shared,
  existing,
  onCreate,
  onUpdate,
  onCancel,
}: RecordsImportDialogProps) {
  const title = existing?.title || shared?.note.title || shared?.note.text || '';
  return (
    <Modal
      opened={Boolean(shared && existing)}
      onClose={onCancel}
      centered
      size="sm"
      radius="lg"
      withCloseButton={false}
      transitionProps={{ duration: getMotionDurationMs() }}
      overlayProps={{ backgroundOpacity: 0.55 }}
      title="Такое задание уже есть"
    >
      <Text size="sm" c="dimmed">
        {`«${title}» уже есть в списке этой дисциплины. Создать новую запись или обновить существующую?`}
      </Text>
      <Stack gap="sm" mt="lg">
        <Button onClick={onCreate}>Создать новую</Button>
        <Button variant="default" onClick={onUpdate}>
          Обновить старую
        </Button>
        <Button variant="subtle" color="gray" onClick={onCancel}>
          Отмена
        </Button>
      </Stack>
    </Modal>
  );
}
