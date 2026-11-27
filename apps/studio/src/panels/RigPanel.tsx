import { useState } from "react";
import type { Vec } from "@pixart/rig";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useProject } from "../state/project.js";

const NONE = "__none__";

function Num({ label, value, onCommit, step = 1 }: { label: string; value: number; onCommit: (v: number) => void; step?: number }) {
  return (
    <Label className="gap-1 font-normal">
      {label}
      <Input
        type="number"
        step={step}
        value={value}
        className="h-6 w-[72px]"
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onCommit(v);
        }}
      />
    </Label>
  );
}

export function RigPanel() {
  const {
    rig, layers, pose, selectedBone, selectBone,
    createRig, deleteRig, addBone, deleteBone, updateBone,
    renameBone, setBinding, setOrigin, setBoneDelta, resetPose, setInteract,
  } = useProject();
  const [rename, setRename] = useState("");

  if (!rig) {
    return (
      <section aria-label="rig" className="space-y-2">
        <h2 className="text-sm font-semibold">rig</h2>
        <p className="text-muted-foreground">no rig — poses need bones</p>
        <Button onClick={createRig}>create rig</Button>
      </section>
    );
  }

  const bone = rig.bones.find((b) => b.id === selectedBone) ?? null;
  const movable = rig.bones.filter((b) => b.length > 0);

  return (
    <section aria-label="rig" className="space-y-2">
      <h2 className="text-sm font-semibold">rig</h2>
      <div className="flex gap-1.5">
        <Button size="sm" onClick={() => setInteract("rig")}>drag on canvas</Button>
        <Button size="sm" variant="secondary" onClick={resetPose}>reset pose</Button>
        <Button size="sm" variant="destructive" onClick={deleteRig}>delete rig</Button>
      </div>
      <ul className="list-none p-0 space-y-0.5">
        {rig.bones.map((b) => (
          <li key={b.id} className="flex gap-1.5 items-center">
            <Button
              size="sm"
              variant={b.id === selectedBone ? "default" : "ghost"}
              className="flex-1 justify-start"
              onClick={() => { selectBone(b.id); setRename(b.id); }}
            >
              {b.id}{b.length === 0 ? " (pin)" : ""}
            </Button>
            <span className="text-muted-foreground text-xs">{b.parent ?? "root"}</span>
            <Button size="sm" variant="ghost" onClick={() => addBone(b.id)} title={`add child of ${b.id}`}>+child</Button>
            <Button size="sm" variant="ghost" onClick={() => deleteBone(b.id)} aria-label={`delete ${b.id}`}>×</Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="secondary" onClick={() => addBone(null)}>+ root bone</Button>

      {bone && (
        <fieldset className="border border-border rounded-md p-2 space-y-2">
          <legend className="text-xs px-1">{bone.id}</legend>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              renameBone(bone.id, rename);
            }}
          >
            <Input value={rename} onChange={(e) => setRename(e.target.value)} aria-label="bone name" className="h-6" />
            <Button size="sm" type="submit">rename</Button>
          </form>
          <div className="flex gap-2">
            <Num label="rest°" value={+(bone.restAngle * 180 / Math.PI).toFixed(1)} onCommit={(v) => updateBone(bone.id, { restAngle: v * Math.PI / 180 })} step={5} />
            <Num label="len" value={bone.length} onCommit={(v) => updateBone(bone.id, { length: Math.max(0, Math.round(v)) })} />
          </div>
          <div className="flex gap-2">
            <Num label="min°" value={+(bone.minAngle * 180 / Math.PI).toFixed(1)} onCommit={(v) => updateBone(bone.id, { minAngle: v * Math.PI / 180 })} step={5} />
            <Num label="max°" value={+(bone.maxAngle * 180 / Math.PI).toFixed(1)} onCommit={(v) => updateBone(bone.id, { maxAngle: v * Math.PI / 180 })} step={5} />
          </div>
          <div>
            <Label className="gap-1.5 font-normal">parent
              <Select
                value={bone.parent ?? NONE}
                onValueChange={(v) => updateBone(bone.id, { parent: v === NONE ? null : v })}
              >
                <SelectTrigger className="h-6 w-[120px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>root</SelectItem>
                  {rig.bones.filter((b) => b.id !== bone.id).map((b) => <SelectItem key={b.id} value={b.id}>{b.id}</SelectItem>)}
                </SelectContent>
              </Select>
            </Label>
          </div>
          <div className="flex gap-2">
            <Num label="off.x" value={bone.offset?.x ?? 0} onCommit={(v) => updateBone(bone.id, { offset: { x: v, y: bone.offset?.y ?? 0 } })} />
            <Num label="off.y" value={bone.offset?.y ?? 0} onCommit={(v) => updateBone(bone.id, { offset: { x: bone.offset?.x ?? 0, y: v } })} />
          </div>
        </fieldset>
      )}

      <fieldset className="border border-border rounded-md p-2 space-y-1.5">
        <legend className="text-xs px-1">bindings (layer → bone)</legend>
        {layers.map((l) => {
          const bound = rig.bindings.find((bd) => bd.layer === l.name)?.bone ?? NONE;
          return (
            <div key={l.name}>
              <Label className="gap-1.5 font-normal">{l.name}
                <Select value={bound} onValueChange={(v) => setBinding(l.name, v === NONE ? null : v)}>
                  <SelectTrigger className="h-6 w-[140px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>— unbound —</SelectItem>
                    {rig.bones.map((b) => <SelectItem key={b.id} value={b.id}>{b.id}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Label>
            </div>
          );
        })}
        <div className="flex gap-2">
          <Num label="origin.x" value={rig.origin.x} onCommit={(v) => setOrigin({ ...rig.origin, x: v } satisfies Vec)} />
          <Num label="origin.y" value={rig.origin.y} onCommit={(v) => setOrigin({ ...rig.origin, y: v } satisfies Vec)} />
        </div>
      </fieldset>

      {movable.length > 0 && (
        <fieldset className="border border-border rounded-md p-2 space-y-1.5">
          <legend className="text-xs px-1">pose</legend>
          {movable.map((b) => (
            <Label key={b.id} className="font-normal">
              <span className="w-16 truncate">{b.id}</span>
              <Slider
                value={[pose[b.id] ?? 0]}
                min={b.minAngle}
                max={b.maxAngle}
                step={0.01}
                onValueChange={([v]) => setBoneDelta(b.id, v ?? 0)}
                className="flex-1"
                aria-label={`${b.id} delta`}
              />
              <span className="text-muted-foreground w-10 text-right">{((pose[b.id] ?? 0) * 180 / Math.PI).toFixed(0)}°</span>
            </Label>
          ))}
        </fieldset>
      )}
    </section>
  );
}
