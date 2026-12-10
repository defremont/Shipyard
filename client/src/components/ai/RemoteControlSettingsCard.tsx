import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Smartphone } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

/**
 * Claude Code's own Remote Control: a session shows up in claude.ai/code and in
 * the Claude app, so it can be followed and answered from another device. It is
 * off until asked for, because the conversation then goes through the account.
 */
export function RemoteControlSettingsCard() {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
    staleTime: 30_000,
  })

  const save = useMutation({
    mutationFn: (enabled: boolean) => api.updateSettings({ claudeRemoteControl: enabled }),
    onSuccess: (settings) => {
      queryClient.setQueryData(['settings'], settings)
      toast.success(settings.claudeRemoteControl ? 'Remote Control on for new sessions' : 'Remote Control off for new sessions')
    },
    onError: (err: any) => toast.error(err.message || 'Could not save the setting'),
  })

  const enabled = data?.claudeRemoteControl === true

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-primary" />
          Remote Control
        </CardTitle>
        <CardDescription className="text-xs">
          Follow and answer Claude Code sessions from your phone or another computer, at claude.ai/code.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <button
          onClick={() => save.mutate(!enabled)}
          disabled={save.isPending}
          className="flex w-full items-center justify-between rounded-md border px-3 py-2.5 transition-colors hover:bg-accent/50"
        >
          <div className="text-left">
            <span className="text-sm font-medium">Start Claude sessions with Remote Control</span>
            <p className="text-xs text-muted-foreground">
              Applies to sessions opened from now on. Requires Claude Code signed in with a claude.ai subscription.
            </p>
          </div>
          <div className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', enabled ? 'bg-primary' : 'bg-muted')}>
            <div className={cn(
              'absolute top-0.5 h-4 w-4 rounded-full bg-background transition-transform',
              enabled ? 'translate-x-4' : 'translate-x-0.5'
            )} />
          </div>
        </button>
      </CardContent>
    </Card>
  )
}
