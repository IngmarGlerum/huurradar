import { Box, Dialog, Flex, Portal, Text } from '@chakra-ui/react';
import { useMemo, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';

// Compacte fotogalerij in een woningkaart: ‹ › en vergroten verschijnen bij hover (op touch altijd).
// Klikken op de foto opent de galerij groot, over de hele pagina.

const icon = (d: string, size = 20) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const CHEVRON_LEFT = 'M15 18l-6-6 6-6';
const CHEVRON_RIGHT = 'M9 18l6-6-6-6';
const EXPAND = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7';
const CLOSE = 'M18 6L6 18M6 6l12 12';

const navButton = {
  position: 'absolute',
  top: '50%',
  transform: 'translateY(-50%)',
  width: '40px',
  height: '40px',
  borderRadius: '999px',
  border: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
} as const;

function useSwipe(onSwipe: (dir: 1 | -1) => void) {
  const start = useRef<number | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => (start.current = e.touches[0]?.clientX ?? null),
    onTouchEnd: (e: TouchEvent) => {
      const end = e.changedTouches[0]?.clientX;
      if (start.current != null && end != null && Math.abs(end - start.current) > 40) onSwipe(end < start.current ? 1 : -1);
      start.current = null;
    },
  };
}

export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const photos = useMemo(() => images.filter((u) => !failed.has(u)), [images, failed]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const n = photos.length;
  const current = n ? Math.min(index, n - 1) : 0;
  const go = (dir: number) => setIndex((i) => (Math.min(i, n - 1) + dir + n) % n);
  const swipe = useSwipe(go);
  const fail = (url: string) => setFailed((f) => new Set(f).add(url));

  if (n === 0) return null;
  const src = photos[current]!;

  const onOverlayKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };

  return (
    <>
      <Box
        position="relative"
        flexShrink={0}
        w={{ base: 'full', md: '280px' }}
        aspectRatio={4 / 3}
        bg="gray.100"
        overflow="hidden"
        borderTopLeftRadius="inherit"
        borderTopRightRadius={{ base: 'inherit', md: 0 }}
        borderBottomLeftRadius={{ base: 0, md: 'inherit' }}
        css={{
          '& .gallery-control': { opacity: 0, transition: 'opacity 0.15s' },
          '&:hover .gallery-control, &:focus-within .gallery-control': { opacity: 1 },
          '@media (hover: none)': { '& .gallery-control': { opacity: 1 } },
        }}
        {...swipe}
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Foto's van ${title} groot bekijken`}
          style={{ display: 'block', width: '100%', height: '100%', padding: 0, border: 'none', cursor: 'zoom-in', background: 'none' }}
        >
          <img
            src={src}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => fail(src)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </button>

        {n > 1 && (
          <>
            <button
              type="button"
              className="gallery-control"
              onClick={() => go(-1)}
              aria-label="Vorige foto"
              style={{ ...navButton, left: 8, background: 'rgba(255,255,255,0.9)', color: '#0F172A' }}
            >
              {icon(CHEVRON_LEFT)}
            </button>
            <button
              type="button"
              className="gallery-control"
              onClick={() => go(1)}
              aria-label="Volgende foto"
              style={{ ...navButton, right: 8, background: 'rgba(255,255,255,0.9)', color: '#0F172A' }}
            >
              {icon(CHEVRON_RIGHT)}
            </button>
          </>
        )}

        <button
          type="button"
          className="gallery-control"
          onClick={() => setOpen(true)}
          aria-label="Galerij vergroten"
          style={{ ...navButton, top: 8, right: 8, transform: 'none', width: 36, height: 36, background: 'rgba(15,23,42,0.7)', color: '#FFFFFF' }}
        >
          {icon(EXPAND, 18)}
        </button>

        {n > 1 && (
          <Text
            position="absolute"
            bottom={2}
            left="50%"
            transform="translateX(-50%)"
            px={2}
            py={0.5}
            borderRadius="full"
            bg="rgba(15,23,42,0.7)"
            color="white"
            fontSize="xs"
            fontWeight="medium"
          >
            {current + 1} / {n}
          </Text>
        )}
      </Box>

      <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} size="full" motionPreset="scale">
        <Portal>
          <Dialog.Backdrop bg="rgba(2,6,23,0.92)" />
          <Dialog.Positioner>
            <Dialog.Content bg="transparent" boxShadow="none" color="white" onKeyDown={onOverlayKey} aria-label={`Foto's van ${title}`}>
              <Flex direction="column" h="100dvh" p={{ base: 2, md: 6 }} gap={3}>
                <Flex justify="space-between" align="center" gap={3}>
                  <Text fontWeight="semibold" truncate>
                    {title}
                  </Text>
                  <Flex align="center" gap={3} flexShrink={0}>
                    <Text fontSize="sm" color="whiteAlpha.800">
                      {current + 1} / {n}
                    </Text>
                    <Dialog.CloseTrigger
                      aria-label="Sluiten"
                      position="static"
                      w="44px"
                      h="44px"
                      borderRadius="full"
                      bg="whiteAlpha.200"
                      color="white"
                      display="flex"
                      alignItems="center"
                      justifyContent="center"
                      _hover={{ bg: 'whiteAlpha.300' }}
                    >
                      {icon(CLOSE, 22)}
                    </Dialog.CloseTrigger>
                  </Flex>
                </Flex>

                <Box position="relative" flex="1" minH={0} {...swipe}>
                  <img
                    src={src}
                    alt={`Foto ${current + 1} van ${n}`}
                    referrerPolicy="no-referrer"
                    onError={() => fail(src)}
                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                  />
                  {n > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => go(-1)}
                        aria-label="Vorige foto"
                        style={{ ...navButton, left: 8, width: 52, height: 52, background: 'rgba(15,23,42,0.6)', color: '#FFFFFF' }}
                      >
                        {icon(CHEVRON_LEFT, 28)}
                      </button>
                      <button
                        type="button"
                        onClick={() => go(1)}
                        aria-label="Volgende foto"
                        style={{ ...navButton, right: 8, width: 52, height: 52, background: 'rgba(15,23,42,0.6)', color: '#FFFFFF' }}
                      >
                        {icon(CHEVRON_RIGHT, 28)}
                      </button>
                    </>
                  )}
                </Box>

                {n > 1 && (
                  <Flex gap={2} overflowX="auto" justify={{ base: 'flex-start', md: 'center' }} pb={1} flexShrink={0}>
                    {photos.map((u, i) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setIndex(i)}
                        aria-label={`Foto ${i + 1}`}
                        aria-current={i === current}
                        style={{
                          flexShrink: 0,
                          width: 72,
                          height: 54,
                          padding: 0,
                          border: i === current ? '2px solid #F97316' : '2px solid transparent',
                          borderRadius: 6,
                          overflow: 'hidden',
                          opacity: i === current ? 1 : 0.6,
                          cursor: 'pointer',
                          background: 'none',
                        }}
                      >
                        <img
                          src={u}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() => fail(u)}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                      </button>
                    ))}
                  </Flex>
                )}
              </Flex>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}
