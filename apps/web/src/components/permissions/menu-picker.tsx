'use client';

import { Checkbox, cn } from '@medicore/ui';
import { usePermissionModules, type PermissionActionDef, type PermissionModuleDef } from '@/hooks/use-permission-modules';

interface MenuPickerProps {
  value: string[];
  onChange: (keys: string[]) => void;
  disabled?: boolean;
}

const keyOf = (m: PermissionModuleDef, a: PermissionActionDef) => `${m.key}:${a.key}`;
/** Actions with their own menu (e.g. TP / CP / RP on sale) are not granted by ticking the module. */
const ownMenus = (m: PermissionModuleDef) => m.actions.filter((a) => a.menu);
const keysOf = (m: PermissionModuleDef, withOwnMenus: boolean) =>
  m.actions.filter((a) => withOwnMenus || !a.menu).map((a) => keyOf(m, a));

/**
 * One checkbox per menu, in the sidebar's order. A ticked menu is visible and usable, except the actions that have
 * their own checkbox right under it; unticked menus are hidden and blocked. Driven by `GET /permissions/modules`.
 */
export function MenuPicker({ value, onChange, disabled }: MenuPickerProps) {
  const { modules } = usePermissionModules();
  const selected = new Set(value);
  const isOn = (m: PermissionModuleDef) => selected.has(`${m.key}:read`);
  const allOn = modules.length > 0 && modules.every(isOn);

  // Unticking a menu also drops its own-menu actions; ticking adds them only for "Select all menus".
  const setMenus = (targets: PermissionModuleDef[], checked: boolean, withOwnMenus = !checked) => {
    const next = new Set(selected);
    targets.forEach((m) => keysOf(m, withOwnMenus).forEach((k) => (checked ? next.add(k) : next.delete(k))));
    onChange([...next]);
  };

  const toggleKey = (key: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(key);
    else next.delete(key);
    onChange([...next]);
  };

  const groups = modules.reduce<string[]>((acc, m) => (acc.includes(m.group) ? acc : [...acc, m.group]), []);

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Checkbox checked={allOn} disabled={disabled} onCheckedChange={(c) => setMenus(modules, !!c, true)} />
        Select all menus
      </label>

      <div className="rounded-lg border bg-muted/30">
        {groups.map((group) => (
          <div key={group} className="border-b px-4 py-3 last:border-b-0">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</p>
            <div className="space-y-2">
              {modules
                .filter((m) => m.group === group)
                .map((m) => (
                  <div key={m.key} className="space-y-2">
                    <label className={cn('flex items-center gap-2 text-sm', m.parent && 'pl-6')}>
                      <Checkbox checked={isOn(m)} disabled={disabled} onCheckedChange={(c) => setMenus([m], !!c)} />
                      {m.label}
                    </label>
                    {ownMenus(m).map((a) => (
                      <label key={a.key} className={cn('flex items-center gap-2 pl-6 text-sm', !isOn(m) && 'opacity-50')}>
                        <Checkbox
                          checked={selected.has(keyOf(m, a))}
                          disabled={disabled || !isOn(m)}
                          onCheckedChange={(c) => toggleKey(keyOf(m, a), !!c)}
                        />
                        {a.menu}
                      </label>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
