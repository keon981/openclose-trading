import { SaveIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { fetch } from 'void/client';
import { Button } from '#components/ui/button';
import { Field, FieldError, FieldLabel } from '#components/ui/field';
import { Input } from '#components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '#components/ui/popover';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import type { Screen, ScreenConditions } from '../market/screening.ts';
import { unwrap } from '../rpc/envelope.ts';
import { PRESETS } from './screen-presets.ts';
import { useRequest } from './use-request.ts';

interface ScreenPickerProps {
  conditions: ScreenConditions;
  onPick: (conditions: ScreenConditions) => void;
}

interface SaveScreenProps {
  onSave: (name: string) => Promise<void>;
}

const fetchScreens = async (signal: AbortSignal): Promise<Screen[]> =>
  unwrap(await fetch('/api/list-screens', { signal }));

const isSame = (left: ScreenConditions, right: ScreenConditions): boolean =>
  left.industry === right.industry &&
  left.ranges.length === right.ranges.length &&
  left.ranges.every(({ max, metric, min }, index) => {
    const other = right.ranges[index];
    return max === other.max && metric === other.metric && min === other.min;
  });

function SaveScreen({ onSave }: SaveScreenProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [name, setName] = useState('');

  const save = async (): Promise<void> => {
    try {
      await onSave(name.trim());
      setIsOpen(false);
      setHasFailed(false);
    } catch (error) {
      console.error('The screen was not saved:', error);
      setHasFailed(true);
    }
  };

  return (
    <Popover onOpenChange={setIsOpen} open={isOpen}>
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        <SaveIcon data-icon="inline-start" />
        儲存
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60">
        <form action={save} className="flex items-end gap-2">
          <Field data-invalid={hasFailed || undefined}>
            <FieldLabel htmlFor="screen-name">選股組合名稱</FieldLabel>
            <Input id="screen-name" onChange={({ target }) => setName(target.value)} value={name} />
            {hasFailed ? <FieldError>沒有存成功，再試一次。</FieldError> : null}
          </Field>
          <Button disabled={!name.trim()} type="submit">
            儲存
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Built-in and saved sets of conditions: picks one, saves the ones in use, or removes one. */
export function ScreenPicker({ conditions, onPick }: ScreenPickerProps) {
  const { data: stored = [] } = useRequest('screens', fetchScreens);
  const [changed, setChanged] = useState<Screen[]>();
  const saved = changed ?? stored;
  const screens = [...PRESETS, ...saved];
  const current = screens.find((screen) => isSame(screen.conditions, conditions));
  const currentSaved = saved.find(({ id }) => id === current?.id);

  const save = async (name: string): Promise<void> => {
    const id = saved.find((screen) => screen.name === name)?.id ?? crypto.randomUUID();
    const screen = { conditions, id, name };
    unwrap(await fetch('/api/save-screen', { body: screen, method: 'POST' }));
    setChanged([...saved.filter((other) => other.id !== id), screen]);
  };

  const remove = async (id: string): Promise<void> => {
    unwrap(await fetch('/api/remove-screen', { body: { id }, method: 'POST' }));
    setChanged(saved.filter((screen) => screen.id !== id));
  };

  return (
    <>
      <Select
        items={screens.map(({ id, name }) => ({ label: name, value: id }))}
        onValueChange={(id) => {
          const picked = screens.find((screen) => screen.id === id);
          if (picked) {
            onPick(picked.conditions);
          }
        }}
        value={current?.id ?? null}
      >
        <SelectTrigger aria-label="選股組合" size="sm">
          <SelectValue placeholder="選股組合" />
        </SelectTrigger>
        <SelectContent align="start" alignItemWithTrigger={false} className="w-auto">
          {saved.length > 0 ? (
            <SelectGroup>
              <SelectLabel>我的</SelectLabel>
              {saved.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
          <SelectGroup>
            <SelectLabel>內建</SelectLabel>
            {PRESETS.map(({ id, name }) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {currentSaved ? (
        <Button
          aria-label={`刪除「${currentSaved.name}」`}
          onClick={() =>
            remove(currentSaved.id).catch((error: unknown) =>
              console.error('The screen was not removed:', error),
            )
          }
          size="icon-sm"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      ) : null}
      {conditions.ranges.length > 0 && !current ? <SaveScreen onSave={save} /> : null}
    </>
  );
}
