import type { ReactNode } from 'react';

type HomeProps = { application: string };

const Home = ({ application }: HomeProps): ReactNode => {
  return (
    <>
      <h1>{application} runs</h1>
      <p>This page is frontend/src/pages/Home.tsx, and src/pages.rt gives it its props.</p>
    </>
  );
};

export default Home;
