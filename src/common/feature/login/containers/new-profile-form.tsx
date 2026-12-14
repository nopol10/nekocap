import { DISCORD_INVITE_URL } from "@/common/constants";
import { updateCaptionerProfile } from "@/common/feature/captioner/actions";
import { captionerSelector } from "@/common/feature/captioner/selectors";
import { userDataSelector } from "@/common/feature/login/selectors";
import { languageOptions } from "@/common/language-utils";
import { Button, Form, Input, Select, Typography } from "antd";
import { Controller, useForm } from "react-hook-form";
import { useDispatch, useSelector } from "react-redux";
import styled from "styled-components";
const { Title, Text, Link } = Typography;
const { TextArea } = Input;

const Page = styled.div``;

type FormType = {
  name: string;
  donationLink: string;
  profileMessage: string;
  languageCodes: string[];
};

const profileMessageLabel = (
  <div>
    <Text>Profile Message</Text>
    <br />
    <Text style={{ fontSize: "0.85em", whiteSpace: "break-spaces" }}>
      (Formatting in{" "}
      <Link
        href="https://www.markdownguide.org/cheat-sheet/"
        target="_blank"
        rel="noreferrer"
      >
        Markdown
      </Link>{" "}
      is supported)
    </Text>
  </div>
);

type NewProfileFormProps = {
  onSubmitSuccess: () => void;
};

export const NewProfileForm = ({ onSubmitSuccess }: NewProfileFormProps) => {
  const dispatch = useDispatch();
  const userData = useSelector(userDataSelector);
  const captioner = useSelector(captionerSelector);

  const { languageCodes, name, profileMessage, donationLink } =
    captioner.captioner || {};
  const {
    handleSubmit,
    formState: { errors },
    control,
  } = useForm<FormType>();
  if (!userData) {
    return null;
  }
  const onSubmit = (data: FormType) => {
    if (!data.languageCodes || data.languageCodes.length <= 0) {
      return;
    }
    const { languageCodes, name, profileMessage, donationLink } = data;
    dispatch(
      updateCaptionerProfile.request({
        name,
        languageCodes,
        profileMessage,
        donationLink,
      }),
    ).then(() => {
      onSubmitSuccess();
    });
  };

  const labelSpan = { md: 10 };

  return (
    <Page>
      <Title level={3}>Welcome to NekoCap!</Title>
      <Title level={4}>
        Fill in some basic information before we get started!
      </Title>
      <Title level={5} style={{ marginBottom: "20px" }}>
        Don&apos;t worry, you can edit these later (apart from your display
        name)
      </Title>
      <Form onFinish={handleSubmit(onSubmit)}>
        <Form.Item
          label="Display name"
          labelCol={labelSpan}
          htmlFor="new-profile-name"
        >
          <Controller
            render={({ field }) => (
              <Input id="new-profile-name" required {...field} />
            )}
            name={"name"}
            control={control}
            defaultValue={name}
            rules={{ required: true }}
          ></Controller>
        </Form.Item>
        <Title level={5}>
          We do not collect emails so please join the NekoCap Discord{" "}
          <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">
            here
          </a>{" "}
          to get the latest news and updates.
        </Title>
        <Form.Item
          label="Proficient languages"
          htmlFor="new-profile-languages"
          validateStatus={errors.languageCodes ? "error" : "success"}
          labelCol={labelSpan}
        >
          <Controller
            render={({ field }) => (
              <Select
                id="new-profile-languages"
                mode="multiple"
                showSearch
                size={"large"}
                placeholder={"You can select more than 1!"}
                filterOption={(input, option) =>
                  option.props.children
                    .toLowerCase()
                    .indexOf(input.toLowerCase()) >= 0 ||
                  option.props.value
                    .toLowerCase()
                    .indexOf(input.toLowerCase()) >= 0
                }
                {...field}
              >
                {languageOptions}
              </Select>
            )}
            name={"languageCodes"}
            control={control}
            defaultValue={languageCodes}
            rules={{ required: true, minLength: 1 }}
          />
        </Form.Item>
        <Form.Item
          label={profileMessageLabel}
          labelCol={labelSpan}
          htmlFor="new-profile-message"
        >
          <Controller
            name={"profileMessage"}
            render={({ field }) => (
              <TextArea
                id="new-profile-message"
                style={{ height: "300px" }}
                {...field}
              />
            )}
            control={control}
            defaultValue={profileMessage}
          />
        </Form.Item>
        <Form.Item
          label="Donation link (Patreon, Ko-fi etc)"
          labelCol={labelSpan}
          htmlFor="new-profile-donation-link"
        >
          <Controller
            render={({ field }) => (
              <Input id="new-profile-donation-link" {...field} />
            )}
            name={"donationLink"}
            control={control}
            defaultValue={donationLink}
            rules={{ required: false }}
          ></Controller>
        </Form.Item>
        <Form.Item style={{ textAlign: "right" }}>
          <Button type="primary" htmlType="submit">
            Submit
          </Button>
        </Form.Item>
      </Form>
    </Page>
  );
};
