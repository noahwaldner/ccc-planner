import type { TeamPerson } from "@shared/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { initials, personColor } from "@/lib/colors";
import { cn } from "@/lib/utils";

export function PersonAvatar({ person, className }: { person: TeamPerson; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-black ring-2 ring-background",
            className,
          )}
          style={{ background: personColor(person.id) }}
        >
          {initials(person.name)}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {person.name}
        {person.is_me && " (you)"}
      </TooltipContent>
    </Tooltip>
  );
}

export function PersonStack({ people, max = 6 }: { people: TeamPerson[]; max?: number }) {
  return (
    <span className="flex items-center -space-x-1">
      {people.slice(0, max).map((p) => (
        <PersonAvatar key={p.id} person={p} />
      ))}
      {people.length > max && (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold ring-2 ring-background">
          +{people.length - max}
        </span>
      )}
    </span>
  );
}
