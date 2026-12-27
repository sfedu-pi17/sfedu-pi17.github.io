import { Button, Group, Modal, Stack, Text } from '@mantine/core';

import type { ImportMode } from '@/hooks/useBackup';
import type { ParsedBackup } from '@/pkg/backup';
import { getMotionDurationMs } from '@/pkg/motion';
import { formatFileSize } from '@/pkg/records';

type BackupImportDialogProps = {
  backup: ParsedBackup | null;
  busy: boolean;
  onApply: (mode: ImportMode) => void;
  onCancel: () => void;
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('ru-RU');
}

export default function BackupImportDialog({
  backup,
  busy,
  onApply,
  onCancel,
}: BackupImportDialogProps) {
  const summary = backup?.summary;
  return (
    <Modal
      opened={Boolean(backup)}
      onClose={onCancel}
      centered
      size="sm"
      radius="lg"
      withCloseButton={false}
      transitionProps={{ duration: getMotionDurationMs() }}
      overlayProps={{ backgroundOpacity: 0.55 }}
      title="Импорт резервной копии"
    >
      {backup && summary && (
        <Stack gap="xs">
          <Text fw={600}>
            {summary.kind === 'full' ? 'Все данные' : 'Только задания'}
            {summary.exportedAt ? ` · ${formatDate(summary.exportedAt)}` : ''}
          </Text>
          <Text size="sm" c="dimmed">
            Дисциплин: {summary.disciplines} · активных: {summary.active} · в архиве:{' '}
            {summary.archived}
          </Text>
          <Text size="sm" c="dimmed">
            Вложений: {summary.attachments}
            {summary.size > 0 ? ` · ${formatFileSize(summary.size)}` : ''}
          </Text>
          <Text size="sm">
            «Объединить» сохранит текущие записи и добавит из файла. «Заменить» удалит текущие
            задания и оставит только данные из файла.
          </Text>
          {summary.kind === 'full' && (
            <Text size="xs" c="dimmed">
              Тема, срок архива и пометки пар тоже будут заменены.
            </Text>
          )}
          <Group grow gap="sm" mt="md">
            <Button variant="default" onClick={onCancel} disabled={busy}>
              Отмена
            </Button>
            <Button onClick={() => onApply('merge')} loading={busy}>
              Объединить
            </Button>
          </Group>
          <Button color="red" variant="light" onClick={() => onApply('replace')} disabled={busy}>
            Заменить текущие
          </Button>
        </Stack>
      )}
    </Modal>
  );
}
