import React from 'react';
import EditorWorkspace from './editor/EditorWorkspace.jsx';
import ImportScreen from './import/ImportScreen.jsx';
import { useWebsiteImport } from './import/useWebsiteImport.js';

export default function App() {
  const { url, setUrl, startImport, closeProject, isCrawling, error, project } = useWebsiteImport();

  if (project) {
    return <EditorWorkspace project={project} onClose={closeProject} />;
  }

  return (
    <ImportScreen
      url={url}
      onUrlChange={setUrl}
      onSubmit={startImport}
      isCrawling={isCrawling}
      error={error}
    />
  );
}
