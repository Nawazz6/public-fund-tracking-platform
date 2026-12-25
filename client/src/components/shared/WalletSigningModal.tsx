import { Loader2, Wallet } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useWallet } from '@/wallet/useWallet';

/**
 * Blocking confirmation overlay displayed while a Contractor or Auditor signs
 * and awaits confirmation of a MetaMask transaction (UI/UX Spec §23).
 */
export function WalletSigningModal() {
  const { signingState, signingActionLabel } = useWallet();
  const isOpen = signingState !== 'idle';

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        className="max-w-md [&>button]:hidden"
      >
        <DialogHeader className="items-center text-center">
          <div className="mb-2 flex size-11 items-center justify-center rounded-full border bg-muted text-foreground">
            {signingState === 'confirming' ? (
              <Loader2 className="size-5 animate-spin text-accent" aria-hidden="true" />
            ) : (
              <Wallet className="size-5 text-accent" aria-hidden="true" />
            )}
          </div>
          <DialogTitle>
            {signingState === 'confirming'
              ? 'Confirming on blockchain…'
              : signingActionLabel || 'Confirm in MetaMask'}
          </DialogTitle>
          <DialogDescription>
            {signingState === 'confirming'
              ? 'Your signed transaction has been submitted to Hardhat Local. Waiting for block confirmation.'
              : 'Please review and confirm the transaction prompt in your MetaMask browser wallet.'}
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
