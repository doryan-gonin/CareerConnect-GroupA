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
          <li key={rule.label} className={met ? "text-success" : "text-muted-foreground"}>
            <StatusIcon
              aria-hidden="true"
              className="mr-1 inline-block size-3.5 align-text-bottom"
            />
            <span className="sr-only">{met ? "Met: " : "Not met: "}</span>
            {rule.label}
          </li>
        );
      })}
    </ul>
  );
}

export default PasswordRequirements;
