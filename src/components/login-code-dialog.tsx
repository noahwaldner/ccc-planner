import { formatCode } from "@shared/codes";
import { Copy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { copyToClipboard, loginLink } from "@/lib/router";

interface LoginCodeDialogProps {
  code: string;
  title: string;
  description: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Extra actions under the copy buttons (e.g. "Log out on this device"). */
  footer?: ReactNode;
}

/** A login code with QR code and copy buttons. Used by members (their own code) and the admin. */
export function LoginCodeDialog({ code, title, description, open, onOpenChange, footer }: LoginCodeDialogProps) {
  const link = loginLink(code);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {/* min-w-0 + truncate: the full login link can't push the dialog wider than its frame. */}
        <div className="flex min-w-0 flex-col items-center gap-3 border bg-muted/40 p-4">
          <div className="bg-white p-2">
            <QRCodeSVG value={link} size={168} />
          </div>
          <div className="font-mono text-xl font-semibold tracking-widest">{formatCode(code)}</div>
          <div className="w-full min-w-0 truncate text-center text-xs text-muted-foreground" title={link}>
            {link}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => copyToClipboard(formatCode(code)).then(() => toast.success("Code copied"))}>
            <Copy /> Copy code
          </Button>
          <Button variant="secondary" onClick={() => copyToClipboard(link).then(() => toast.success("Link copied"))}>
            <Copy /> Copy link
          </Button>
        </div>
        {footer}
      </DialogContent>
    </Dialog>
  );
}
