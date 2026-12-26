import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#components/ui/alert-dialog';

interface LiveRefusalProps {
  onClose: () => void;
  reason?: string;
}

/** Says why the stocks of Taiwan are not live. */
export function LiveRefusal({ onClose, reason }: LiveRefusalProps) {
  return (
    <AlertDialog onOpenChange={(isOpen) => !isOpen && onClose()} open={reason !== undefined}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>即時報價已關閉</AlertDialogTitle>
          <AlertDialogDescription>{reason}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={onClose}>知道了</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
