import { Box, Flex, Progress, Stack, Text } from '@chakra-ui/react';
import type { DakReactions } from '../dak';
import { formatDateTime } from '../format';

// Overzicht van je actuele reacties op DAK, per regio, met het maximum dat die regio toestaat.
export function DakReactionsSummary({ reactions, sources }: { reactions: DakReactions[]; sources: string[] }) {
  const regions = [...new Set(reactions.filter((r) => sources.includes(r.source)).map((r) => r.region))];
  if (regions.length === 0) return null;

  return (
    <Box bg="bg" borderWidth="1px" borderRadius="lg" p={4}>
      <Flex justify="space-between" align="baseline" gap={2} wrap="wrap" mb={3}>
        <Text fontWeight="semibold">Je actuele reacties op DAK</Text>
        <Text fontSize="xs" color="fg.muted">
          Telt woningen die je hier als "Gereageerd" markeert, zolang de reactietermijn loopt
        </Text>
      </Flex>
      <Stack gap={4}>
        {regions.map((region) => (
          <Box key={region}>
            {regions.length > 1 && (
              <Text fontSize="sm" fontWeight="medium" color="fg.muted" mb={2}>
                {region}
              </Text>
            )}
            <Flex gap={4} direction={{ base: 'column', sm: 'row' }}>
              {reactions
                .filter((r) => r.region === region)
                .map((r) => {
                  const full = r.used >= r.max;
                  return (
                    <Box key={r.label} flex="1" minW={0} maxW={{ sm: r.models === 'all' ? '50%' : undefined }}>
                      <Flex justify="space-between" fontSize="sm" mb={1}>
                        <Text>{r.label}</Text>
                        <Text fontWeight="semibold" color={full ? 'orange.700' : 'fg'}>
                          {r.used} / {r.max}
                        </Text>
                      </Flex>
                      <Progress.Root
                        value={Math.min(r.used, r.max)}
                        max={r.max}
                        size="sm"
                        colorPalette={full ? 'orange' : 'blue'}
                        aria-label={`${region}, ${r.label}: ${r.used} van ${r.max} reacties`}
                      >
                        <Progress.Track>
                          <Progress.Range />
                        </Progress.Track>
                      </Progress.Root>
                      <Text fontSize="xs" color="fg.muted" mt={1}>
                        {r.nextExpiry
                          ? `Plek vrij na ${formatDateTime(r.nextExpiry)}`
                          : full
                            ? ''
                            : `Nog ${r.max - r.used} vrij`}
                      </Text>
                    </Box>
                  );
                })}
            </Flex>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}
