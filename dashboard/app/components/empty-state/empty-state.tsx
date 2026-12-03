import { Box, Stack, Text, Title, Image } from "@mantine/core";
import { useNavigate } from "react-router";
import { MainButton } from "~/components/main-button/main-button";

interface EmptyStateProps {
  title?: string;
  subtitle?: string;
  image?: string;
  button?: {
    name: string;
    url: string;
  };
}

export function EmptyState({
  title,
  subtitle,
  image,
  button,
}: EmptyStateProps) {
  const navigate = useNavigate();

  return (
    <Stack align="center" justify="center" gap="4px" py={{ base: "sm", sm: "xl" }} mt={{ base: "sm", sm: "xl" }}>
      {image && (
        <Box
          aria-hidden="true"
          mx="auto"
          mb="md"
          style={{
            width: 96,
            height: 96,
            borderRadius: "50%",
            background: "var(--kasify-accent-soft, #EEF2FF)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Image src={image} alt="" w={48} h={48} style={{ opacity: 0.75 }} />
        </Box>
      )}

      {title && (
        <Title order={3} ta="center" fz={20} c="#0F172A" style={{ letterSpacing: "-0.01em" }}>
          {title}
        </Title>
      )}

      {subtitle && (
        <Text c="dimmed" size="sm" ta="center" maw={600}>
          {subtitle}
        </Text>
      )}

      {button && (
        <MainButton mt="md" onClick={() => navigate(button.url)}>
          {button.name}
        </MainButton>
      )}
    </Stack>
  );
}
