import React from 'react';
import { Composition, Still } from 'remotion';
import { COVER_3X4, COVER_4X3, VELLUM_HEIGHT, VELLUM_WIDTH } from './theme';
import { EditorialCover } from './EditorialCover';
import { EPISODES } from './episodes.generated';

/**
 * Vellum Studio Root — auto-registers every episode (9:16 60fps composition)
 * plus its topic-tailored 4:3 (1660x1242) and 3:4 (1242x1660) editorial cover stills.
 */
export const VellumRoot: React.FC = () => (
  <>
    {EPISODES.map((ep) => (
      <React.Fragment key={ep.slug}>
        <Composition
          id={ep.compositionId}
          component={ep.component}
          durationInFrames={ep.totalFrames}
          fps={ep.fps}
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
        />
        {ep.cover ? (
          <>
            <Still
              id={`${ep.compositionId}-Cover-4x3`}
              component={EditorialCover}
              width={COVER_4X3.width}
              height={COVER_4X3.height}
              defaultProps={{ config: ep.cover, aspect: '4x3' as const }}
            />
            <Still
              id={`${ep.compositionId}-Cover-3x4`}
              component={EditorialCover}
              width={COVER_3X4.width}
              height={COVER_3X4.height}
              defaultProps={{ config: ep.cover, aspect: '3x4' as const }}
            />
          </>
        ) : null}
      </React.Fragment>
    ))}
  </>
);
