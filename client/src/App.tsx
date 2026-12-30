import { createBrowserRouter, NavLink, Outlet, RouterProvider } from 'react-router';
import { useChat } from '@/lib/chat';
import { AssistantPage } from '@/pages/AssistantPage';
import { NewNotePage, NotePage } from '@/pages/NotePage';
import { NotesPage } from '@/pages/NotesPage';
import { TagsPage } from '@/pages/TagsPage';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
  }`;

function Layout() {
  // The chat lives here, so it is still there after you open a source note.
  const chat = useChat();
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 md:px-6">
        <h1 className="text-lg font-semibold text-foreground">Knowledge Base</h1>
        <nav className="flex gap-1">
          <NavLink to="/" end className={linkClass}>
            Notes
          </NavLink>
          <NavLink to="/tags" className={linkClass}>
            Tags
          </NavLink>
          <NavLink to="/assistant" className={linkClass}>
            Assistant
          </NavLink>
        </nav>
      </header>
      <main className="flex-1 p-4 md:p-6">
        <Outlet context={chat} />
      </main>
    </div>
  );
}

function PageNotFound() {
  return <p className="p-10 text-center text-muted-foreground">This page does not exist.</p>;
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <NotesPage /> },
      { path: '/notes/new', element: <NewNotePage /> },
      { path: '/notes/:id', element: <NotePage /> },
      { path: '/tags', element: <TagsPage /> },
      { path: '/assistant', element: <AssistantPage /> },
      { path: '*', element: <PageNotFound /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
