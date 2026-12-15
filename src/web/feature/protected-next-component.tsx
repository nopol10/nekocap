import React, { useContext, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { isLoggedInSelector } from "@/common/feature/login/selectors";
import { captionerSelector } from "@/common/feature/captioner/selectors";
import { routeNames } from "./route-types";
import { Skeleton } from "antd";
import { useRouter } from "next/router";
import { webAutoLogin } from "@/common/feature/login/actions";
import { AutoLoginContext } from "./common/contexts/auto-login-context";
import Router from "next/router";

type ProtectedNextComponentProps = {
  children: JSX.Element;
};

const ProtectedNextComponent = ({
  children,
}: ProtectedNextComponentProps): JSX.Element => {
  const isLoggedIn = useSelector(isLoggedInSelector);
  const captioner = useSelector(captionerSelector);
  const isLoggingIn = useSelector(webAutoLogin.isLoading(undefined));
  const router = useRouter();
  const [isClientLoaded, setIsClientLoaded] = useState(false);
  const hasAttemptedAutoLogin = useContext(AutoLoginContext);

  useEffect(() => {
    setIsClientLoaded(true);
  }, []);
  // A signed-in user without a captioner profile is about to be sent to the
  // profile form. Pages behind this component expect a complete profile, so
  // don't render them in the meantime.
  const needsNewProfile =
    isLoggedIn &&
    !!captioner.captioner &&
    !captioner.captioner.name &&
    router.pathname !== routeNames.profile.new;

  useEffect(() => {
    if (!hasAttemptedAutoLogin || isLoggingIn) {
      return;
    }
    if (hasAttemptedAutoLogin && !isLoggingIn && !isLoggedIn) {
      Router.push("/");
      return;
    }
    if (isLoggedIn && !captioner.captioner) {
      // Still loading captioner data
      return;
    }
    if (needsNewProfile) {
      Router.push(routeNames.profile.new);
    }
  });

  if (
    isClientLoaded &&
    hasAttemptedAutoLogin &&
    isLoggedIn &&
    !needsNewProfile
  ) {
    return children;
  }

  return (
    <>
      <Skeleton active={true} />
    </>
  );
};

export default ProtectedNextComponent;
