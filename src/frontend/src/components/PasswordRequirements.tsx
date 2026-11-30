import { Check, Circle } from "lucide-react";
import { passwordRules } from "../utils/passwordRules";

interface PasswordRequirementsProps {
  password: string;
}

function PasswordRequirements({ password }: PasswordRequirementsProps) {
  return (
    <ul className="mt-2 grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
      {passwordRules.map((rule) => {
        const met = rule.test(password);
        const StatusIcon = met ? Check : Circle;
        return (
          <li
            key={rule.label}
            className={`flex items-start gap-1 ${met ? "text-success" : "text-muted-foreground"}`}
          >
            <span className="grid h-[1lh] shrink-0 place-items-center">
              <StatusIcon aria-hidden="true" className="size-3.5" />
            </span>
            <span>
              <span className="sr-only">{met ? "Met: " : "Not met: "}</span>
              {rule.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default PasswordRequirements;
