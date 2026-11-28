import { Button } from '@/components/ui/button'

function App() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-3xl font-bold tracking-tight">Cinema Ticket Booking System</h1>
      <p className="text-muted-foreground">Tailwind CSS 4 + shadcn/ui đã sẵn sàng.</p>
      <div className="flex gap-2">
        <Button>Đặt vé</Button>
        <Button variant="outline">Xem lịch chiếu</Button>
      </div>
    </main>
  )
}

export default App
